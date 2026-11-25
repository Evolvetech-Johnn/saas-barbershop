-- 0002: fechamento de comanda atômico, comissão por regra, estoque com movimentações,
-- imutabilidade de dinheiro no banco e anti-sobreposição de agendamentos.
-- Idempotente. Nada destrutivo (só relaxa o check de comissoes.valor para aceitar estorno negativo).
--
-- ANTES DE APLICAR, rode esta consulta. Se retornar linhas, há agendamentos sobrepostos
-- no mesmo profissional; corrija/cancele-os antes, senão a constraint falha:
--   select a.id, b.id from agendamentos a join agendamentos b
--     on a.tenant_id = b.tenant_id and a.profissional_id = b.profissional_id and a.id < b.id
--    and a.deleted_at is null and b.deleted_at is null
--    and a.status in ('confirmado','concluido') and b.status in ('confirmado','concluido')
--    and a.data_hora < b.data_hora + b.duracao_minutos * interval '1 minute'
--    and b.data_hora < a.data_hora + a.duracao_minutos * interval '1 minute';

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------------
-- Colunas novas
-- ---------------------------------------------------------------------------
alter table tenants  add column if not exists comissao_padrao_percentual numeric(5,2) not null default 50
  check (comissao_padrao_percentual between 0 and 100);
alter table produtos add column if not exists comissao_percentual numeric(5,2)
  check (comissao_percentual between 0 and 100);

alter table comandas add column if not exists estornada_em timestamptz;
alter table comandas add column if not exists estornada_por uuid references usuarios(id);
alter table comandas add column if not exists estorno_motivo text;
create unique index if not exists comandas_agendamento_unico
  on comandas (agendamento_id) where agendamento_id is not null and deleted_at is null and estornada_em is null;

alter table comanda_itens add column if not exists comissao_percentual numeric(5,2);

alter table comissoes add column if not exists tipo varchar not null default 'comissao';
alter table comissoes drop constraint if exists comissoes_tipo_check;
alter table comissoes add constraint comissoes_tipo_check check (tipo in ('comissao','estorno'));
alter table comissoes drop constraint if exists comissoes_valor_check;
alter table comissoes drop constraint if exists comissoes_valor_tipo_check;
alter table comissoes add constraint comissoes_valor_tipo_check
  check ((tipo = 'comissao' and valor >= 0) or (tipo = 'estorno' and valor <= 0));
create unique index if not exists comissoes_comanda_tipo_unico on comissoes (comanda_id, tipo);

-- ---------------------------------------------------------------------------
-- Movimentações de estoque (insert-only; produtos.quantidade é o saldo em cache,
-- alterado só pelas funções abaixo)
-- ---------------------------------------------------------------------------
create table if not exists movimentacoes_estoque (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  produto_id uuid not null references produtos(id),
  tipo varchar not null check (tipo in ('entrada','venda','estorno','ajuste')),
  quantidade int not null check (quantidade <> 0),  -- com sinal: + entra, - sai
  motivo text,
  comanda_id uuid references comandas(id),
  created_by uuid references usuarios(id),
  created_at timestamptz not null default now()
);
create index if not exists movimentacoes_estoque_produto on movimentacoes_estoque (tenant_id, produto_id, created_at);
alter table movimentacoes_estoque enable row level security;

-- ---------------------------------------------------------------------------
-- Anti-sobreposição de agendamentos (mesmo profissional, intervalos que se cruzam)
-- timestamptz + interval é STABLE; usar timestamp UTC deixa a expressão IMMUTABLE.
-- ---------------------------------------------------------------------------
-- O índice único antigo (mesmo início exato) é substituído pela constraint abaixo e atrapalhava:
-- um horário cancelado só por status continuava "ocupado" para novas reservas.
drop index if exists agendamentos_slot_unico;
alter table agendamentos drop constraint if exists agendamentos_sem_sobreposicao;
alter table agendamentos add constraint agendamentos_sem_sobreposicao exclude using gist (
  tenant_id with =,
  profissional_id with =,
  tsrange(
    (data_hora at time zone 'UTC'),
    (data_hora at time zone 'UTC') + (duracao_minutos * interval '1 minute')
  ) with &&
) where (deleted_at is null and status in ('confirmado','concluido'));

-- ---------------------------------------------------------------------------
-- Imutabilidade (vale inclusive para a service_role do backend)
-- ---------------------------------------------------------------------------
create or replace function trg_comissoes_imutavel() returns trigger language plpgsql as $$
begin
  if new.tenant_id is distinct from old.tenant_id
     or new.comanda_id is distinct from old.comanda_id
     or new.profissional_id is distinct from old.profissional_id
     or new.valor is distinct from old.valor
     or new.percentual is distinct from old.percentual
     or new.tipo is distinct from old.tipo then
    raise exception 'Comissão é insert-only: só o status pode mudar.';
  end if;
  if old.status = 'paga' and new.status <> 'paga' then
    raise exception 'Comissão paga não pode voltar a pendente.';
  end if;
  return new;
end $$;
drop trigger if exists comissoes_imutavel on comissoes;
create trigger comissoes_imutavel before update on comissoes for each row execute function trg_comissoes_imutavel();

create or replace function trg_comandas_imutavel() returns trigger language plpgsql as $$
begin
  -- só estornada_* pode mudar, e uma única vez
  if (to_jsonb(new) - 'estornada_em' - 'estornada_por' - 'estorno_motivo' - 'updated_at')
     is distinct from
     (to_jsonb(old) - 'estornada_em' - 'estornada_por' - 'estorno_motivo' - 'updated_at') then
    raise exception 'Comanda fechada não pode ser alterada. Use o estorno.';
  end if;
  if old.estornada_em is not null and new.estornada_em is distinct from old.estornada_em then
    raise exception 'Comanda já estornada.';
  end if;
  return new;
end $$;
drop trigger if exists comandas_imutavel on comandas;
create trigger comandas_imutavel before update on comandas for each row execute function trg_comandas_imutavel();

create or replace function trg_comanda_itens_imutavel() returns trigger language plpgsql as $$
begin
  raise exception 'Itens de comanda fechada não podem ser alterados.';
end $$;
drop trigger if exists comanda_itens_imutavel on comanda_itens;
create trigger comanda_itens_imutavel before update on comanda_itens for each row execute function trg_comanda_itens_imutavel();

-- ---------------------------------------------------------------------------
-- fechar_comanda: valida tudo contra o catálogo do tenant, recalcula o total,
-- baixa estoque, gera a comissão e conclui o agendamento. Tudo ou nada.
-- Erros de negócio: 'APP:mensagem' (o backend repassa só essas ao cliente).
-- Clube: cliente com assinatura ativa não paga serviços (mesma regra que a tela já mostrava).
-- Comissão: serviço = servicos.comissao_percentual (ou padrão do tenant); produto =
-- produtos.comissao_percentual (ou 0); calculada sobre o valor líquido do item
-- (após clube e desconto rateado).
-- ---------------------------------------------------------------------------
create or replace function fechar_comanda(
  p_tenant uuid, p_usuario uuid, p_profissional uuid, p_cliente uuid, p_agendamento uuid,
  p_forma text, p_desconto numeric, p_desconto_max_pct numeric, p_itens jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_comanda uuid;
  v_item jsonb; v_linha jsonb;
  v_tipo text; v_id uuid; v_qtd int; v_nome text; v_preco numeric; v_pct numeric; v_clube_linha boolean;
  v_linhas jsonb := '[]'::jsonb;
  v_subtotal numeric := 0; v_clube_total numeric := 0; v_pagavel numeric;
  v_desc numeric := round(coalesce(p_desconto, 0), 2);
  v_total numeric; v_bruto numeric; v_base numeric; v_liq numeric; v_comissao numeric := 0;
  v_padrao numeric; v_clube boolean := false;
begin
  if p_forma is null or p_forma not in ('dinheiro','pix','cartao_credito','cartao_debito') then
    raise exception 'APP:Forma de pagamento inválida.';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'APP:Adicione pelo menos um item à comanda.';
  end if;
  if jsonb_array_length(p_itens) > 50 then raise exception 'APP:Itens demais na comanda.'; end if;
  if v_desc < 0 then raise exception 'APP:Desconto inválido.'; end if;

  perform 1 from profissionais where id = p_profissional and tenant_id = p_tenant and ativo and deleted_at is null;
  if not found then raise exception 'APP:Profissional inválido.'; end if;

  if p_cliente is not null then
    perform 1 from clientes where id = p_cliente and tenant_id = p_tenant and deleted_at is null;
    if not found then raise exception 'APP:Cliente inválido.'; end if;
    v_clube := exists (select 1 from assinaturas_fidelidade
                        where tenant_id = p_tenant and cliente_id = p_cliente and status = 'ativo'
                          and (data_fim is null or data_fim > now()));
  end if;

  if p_agendamento is not null then
    perform 1 from agendamentos where id = p_agendamento and tenant_id = p_tenant and deleted_at is null and status <> 'cancelado' for update;
    if not found then raise exception 'APP:Agendamento inválido.'; end if;
    perform 1 from comandas where agendamento_id = p_agendamento and deleted_at is null and estornada_em is null;
    if found then raise exception 'APP:Este agendamento já tem comanda.'; end if;
  end if;

  select comissao_padrao_percentual into v_padrao from tenants where id = p_tenant;
  v_padrao := coalesce(v_padrao, 50);

  -- 1ª passada: preços e comissões vêm do catálogo, nunca do cliente
  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_tipo := v_item->>'tipo';
    v_id := (v_item->>'itemId')::uuid;
    v_qtd := (v_item->>'quantidade')::int;
    if v_qtd is null or v_qtd < 1 or v_qtd > 100 then raise exception 'APP:Quantidade inválida.'; end if;
    v_clube_linha := false;
    if v_tipo = 'servico' then
      select nome, preco, coalesce(comissao_percentual, v_padrao) into v_nome, v_preco, v_pct
        from servicos where id = v_id and tenant_id = p_tenant and ativo and deleted_at is null;
      if not found then raise exception 'APP:Serviço inválido ou inativo.'; end if;
      v_clube_linha := v_clube;
    elsif v_tipo = 'produto' then
      select nome, preco, coalesce(comissao_percentual, 0) into v_nome, v_preco, v_pct
        from produtos where id = v_id and tenant_id = p_tenant and ativo and deleted_at is null;
      if not found then raise exception 'APP:Produto inválido ou inativo.'; end if;
    else
      raise exception 'APP:Tipo de item inválido.';
    end if;
    v_bruto := v_preco * v_qtd;
    v_subtotal := v_subtotal + v_bruto;
    if v_clube_linha then v_clube_total := v_clube_total + v_bruto; end if;
    v_linhas := v_linhas || jsonb_build_object('tipo', v_tipo, 'id', v_id, 'nome', v_nome, 'qtd', v_qtd,
                                                'preco', v_preco, 'pct', v_pct, 'clube', v_clube_linha);
  end loop;

  v_pagavel := v_subtotal - v_clube_total;
  if v_desc > v_pagavel then raise exception 'APP:Desconto maior que o valor da comanda.'; end if;
  if v_pagavel > 0 and v_desc > v_pagavel * coalesce(p_desconto_max_pct, 0) / 100 then
    raise exception 'APP:Desconto acima do limite permitido para o seu perfil.';
  end if;
  v_total := v_pagavel - v_desc;

  insert into comandas (tenant_id, agendamento_id, cliente_id, profissional_id, forma_pagamento, desconto, total, created_by)
  values (p_tenant, p_agendamento, p_cliente, p_profissional, p_forma, v_desc + v_clube_total, v_total, p_usuario)
  returning id into v_comanda;

  -- 2ª passada: itens, estoque e comissão
  for v_linha in select * from jsonb_array_elements(v_linhas) loop
    v_qtd := (v_linha->>'qtd')::int;
    v_preco := (v_linha->>'preco')::numeric;
    v_pct := (v_linha->>'pct')::numeric;
    v_bruto := v_preco * v_qtd;
    v_base := case when (v_linha->>'clube')::boolean then 0 else v_bruto end;
    v_liq := v_base - case when v_pagavel > 0 then v_desc * v_base / v_pagavel else 0 end;
    v_comissao := v_comissao + v_liq * v_pct / 100;

    insert into comanda_itens (comanda_id, tipo, item_id, nome, quantidade, preco_unitario, comissao_percentual)
    values (v_comanda, v_linha->>'tipo', (v_linha->>'id')::uuid, v_linha->>'nome', v_qtd, v_preco, v_pct);

    if v_linha->>'tipo' = 'produto' then
      update produtos set quantidade = quantidade - v_qtd, updated_at = now()
       where id = (v_linha->>'id')::uuid and tenant_id = p_tenant and quantidade >= v_qtd;
      if not found then raise exception 'APP:Estoque insuficiente de "%".', v_linha->>'nome'; end if;
      insert into movimentacoes_estoque (tenant_id, produto_id, tipo, quantidade, motivo, comanda_id, created_by)
      values (p_tenant, (v_linha->>'id')::uuid, 'venda', -v_qtd, 'Venda em comanda', v_comanda, p_usuario);
    end if;
  end loop;

  v_comissao := round(v_comissao, 2);
  if v_comissao > 0 then
    insert into comissoes (tenant_id, comanda_id, profissional_id, valor, percentual, status, tipo)
    values (p_tenant, v_comanda, p_profissional, v_comissao,
            least(100, round(v_comissao / v_total * 100, 2)), 'pendente', 'comissao');
  end if;

  if p_agendamento is not null then
    update agendamentos set status = 'concluido', updated_at = now() where id = p_agendamento and tenant_id = p_tenant;
  end if;

  return v_comanda;
end $$;

-- ---------------------------------------------------------------------------
-- estornar_comanda: nada é apagado. Marca a comanda, devolve estoque e lança
-- comissão negativa (insert-only).
-- ---------------------------------------------------------------------------
create or replace function estornar_comanda(p_tenant uuid, p_comanda uuid, p_usuario uuid, p_motivo text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_c comandas%rowtype;
  v_i record;
begin
  if p_motivo is null or length(trim(p_motivo)) < 3 then raise exception 'APP:Informe o motivo do estorno.'; end if;
  select * into v_c from comandas where id = p_comanda and tenant_id = p_tenant and deleted_at is null for update;
  if not found then raise exception 'APP:Comanda não encontrada.'; end if;
  if v_c.estornada_em is not null then raise exception 'APP:Comanda já estornada.'; end if;

  update comandas set estornada_em = now(), estornada_por = p_usuario, estorno_motivo = trim(p_motivo), updated_at = now()
   where id = p_comanda;

  for v_i in select item_id, quantidade from comanda_itens where comanda_id = p_comanda and tipo = 'produto' loop
    update produtos set quantidade = quantidade + v_i.quantidade, updated_at = now()
     where id = v_i.item_id and tenant_id = p_tenant;
    insert into movimentacoes_estoque (tenant_id, produto_id, tipo, quantidade, motivo, comanda_id, created_by)
    values (p_tenant, v_i.item_id, 'estorno', v_i.quantidade, 'Estorno de comanda', p_comanda, p_usuario);
  end loop;

  insert into comissoes (tenant_id, comanda_id, profissional_id, valor, percentual, status, tipo)
  select tenant_id, comanda_id, profissional_id, -valor, percentual, 'pendente', 'estorno'
    from comissoes where comanda_id = p_comanda and tipo = 'comissao' and tenant_id = p_tenant;

  if v_c.agendamento_id is not null then
    update agendamentos set status = 'confirmado', updated_at = now() where id = v_c.agendamento_id and tenant_id = p_tenant;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- movimentar_estoque: entrada/ajuste manual com trilha
-- ---------------------------------------------------------------------------
create or replace function movimentar_estoque(p_tenant uuid, p_produto uuid, p_delta int, p_tipo text, p_motivo text, p_usuario uuid)
returns int
language plpgsql security definer set search_path = public as $$
declare v_novo int;
begin
  if p_tipo not in ('entrada','ajuste') then raise exception 'APP:Tipo de movimentação inválido.'; end if;
  if p_delta is null or p_delta = 0 then raise exception 'APP:Quantidade inválida.'; end if;
  update produtos set quantidade = quantidade + p_delta, updated_at = now()
   where id = p_produto and tenant_id = p_tenant and deleted_at is null and quantidade + p_delta >= 0
   returning quantidade into v_novo;
  if not found then raise exception 'APP:Produto não encontrado ou estoque ficaria negativo.'; end if;
  insert into movimentacoes_estoque (tenant_id, produto_id, tipo, quantidade, motivo, created_by)
  values (p_tenant, p_produto, p_tipo, p_delta, p_motivo, p_usuario);
  return v_novo;
end $$;

-- só o backend (service_role) executa
revoke all on function fechar_comanda(uuid,uuid,uuid,uuid,uuid,text,numeric,numeric,jsonb) from public, anon, authenticated;
revoke all on function estornar_comanda(uuid,uuid,uuid,text) from public, anon, authenticated;
revoke all on function movimentar_estoque(uuid,uuid,int,text,text,uuid) from public, anon, authenticated;
grant execute on function fechar_comanda(uuid,uuid,uuid,uuid,uuid,text,numeric,numeric,jsonb) to service_role;
grant execute on function estornar_comanda(uuid,uuid,uuid,text) to service_role;
grant execute on function movimentar_estoque(uuid,uuid,int,text,text,uuid) to service_role;
