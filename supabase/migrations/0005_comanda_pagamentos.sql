-- 0005: pagamento dividido (vários meios por comanda) e centavos inteiros na comanda.
-- - comanda_pagamentos: uma linha por meio de pagamento, em centavos, insert-only (update/delete bloqueados).
-- - comandas.total_centavos / desconto_centavos: valores inteiros, preenchidos por fechar_comanda.
--   As colunas numeric (total, desconto) continuam, para os leitores atuais.
-- - comandas.forma_pagamento passa a aceitar 'misto' (mais de um meio).
-- - fechar_comanda troca p_forma (text) por p_pagamentos (jsonb): [{"forma":"pix","valorCentavos":3000},{"forma":"dinheiro"}].
--   No máximo UM item sem valorCentavos: ele recebe o restante. Sem nenhum item sem valor, a soma tem que fechar o total.
-- - resumo_caixa passa a somar o dinheiro a partir dos pagamentos.
-- Idempotente. Remove só a assinatura antiga de fechar_comanda (substituída; o backend novo usa a nova).
-- Aplicar depois da 0004 e publicar o backend novo logo em seguida: o backend antigo chama a assinatura removida.

-- 1) Centavos inteiros na comanda (backfill passa pelo trigger de imutabilidade, que é desligado só aqui)
alter table comandas add column if not exists total_centavos bigint;
alter table comandas add column if not exists desconto_centavos bigint;
alter table comandas disable trigger comandas_imutavel;
update comandas set total_centavos = round(total * 100), desconto_centavos = round(desconto * 100)
 where total_centavos is null or desconto_centavos is null;
alter table comandas enable trigger comandas_imutavel;
alter table comandas alter column total_centavos set not null;
alter table comandas alter column desconto_centavos set not null;
alter table comandas drop constraint if exists comandas_total_centavos_check;
alter table comandas add constraint comandas_total_centavos_check check (total_centavos >= 0 and desconto_centavos >= 0);

alter table comandas drop constraint if exists comandas_forma_pagamento_check;
alter table comandas add constraint comandas_forma_pagamento_check
  check (forma_pagamento in ('dinheiro','pix','cartao_credito','cartao_debito','misto'));

-- 2) Pagamentos
create table if not exists comanda_pagamentos (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  comanda_id uuid not null references comandas(id),
  forma varchar not null check (forma in ('dinheiro','pix','cartao_credito','cartao_debito')),
  valor_centavos bigint not null check (valor_centavos > 0),
  created_at timestamptz not null default now()
);
create index if not exists comanda_pagamentos_comanda on comanda_pagamentos (tenant_id, comanda_id);
alter table comanda_pagamentos enable row level security;

create or replace function trg_pagamento_imutavel() returns trigger language plpgsql as $$
begin
  raise exception 'Pagamento é insert-only: correção é estorno da comanda e novo lançamento.';
end $$;
drop trigger if exists comanda_pagamentos_imutavel on comanda_pagamentos;
create trigger comanda_pagamentos_imutavel before update on comanda_pagamentos for each row execute function trg_pagamento_imutavel();
drop trigger if exists comanda_pagamentos_sem_delete on comanda_pagamentos;
create trigger comanda_pagamentos_sem_delete before delete on comanda_pagamentos for each row execute function trg_financeiro_sem_delete();

-- backfill: comandas antigas tinham um único meio, com o valor total
insert into comanda_pagamentos (tenant_id, comanda_id, forma, valor_centavos, created_at)
select c.tenant_id, c.id, c.forma_pagamento, c.total_centavos, c.data_hora
  from comandas c
 where c.total_centavos > 0 and c.forma_pagamento <> 'misto'
   and not exists (select 1 from comanda_pagamentos p where p.comanda_id = c.id);

-- 3) fechar_comanda com lista de pagamentos
drop function if exists fechar_comanda(uuid,uuid,uuid,uuid,uuid,text,numeric,numeric,jsonb);
create or replace function fechar_comanda(
  p_tenant uuid, p_usuario uuid, p_profissional uuid, p_cliente uuid, p_agendamento uuid,
  p_pagamentos jsonb, p_desconto numeric, p_desconto_max_pct numeric, p_itens jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_comanda uuid;
  v_item jsonb; v_linha jsonb; v_pg jsonb;
  v_tipo text; v_id uuid; v_qtd int; v_nome text; v_preco numeric; v_pct numeric; v_clube_linha boolean;
  v_linhas jsonb := '[]'::jsonb;
  v_subtotal numeric := 0; v_clube_total numeric := 0; v_pagavel numeric;
  v_desc numeric := round(coalesce(p_desconto, 0), 2);
  v_total numeric; v_bruto numeric; v_base numeric; v_liq numeric; v_comissao numeric := 0;
  v_padrao numeric; v_clube boolean := false;
  v_total_c bigint; v_soma bigint := 0; v_sem int := 0; v_resto bigint; v_forma text; v_forma_comanda text;
  v_valor bigint; v_pags jsonb := '[]'::jsonb; v_formas text[] := '{}';
begin
  if p_pagamentos is null or jsonb_typeof(p_pagamentos) <> 'array'
     or jsonb_array_length(p_pagamentos) = 0 or jsonb_array_length(p_pagamentos) > 4 then
    raise exception 'APP:Informe a forma de pagamento.';
  end if;
  for v_pg in select * from jsonb_array_elements(p_pagamentos) loop
    v_forma := v_pg->>'forma';
    if v_forma is null or v_forma not in ('dinheiro','pix','cartao_credito','cartao_debito') then
      raise exception 'APP:Forma de pagamento inválida.';
    end if;
    if (v_pg->>'valorCentavos') is null then
      v_sem := v_sem + 1;
    else
      v_valor := (v_pg->>'valorCentavos')::bigint;
      if v_valor <= 0 then raise exception 'APP:Valor de pagamento inválido.'; end if;
      v_soma := v_soma + v_valor;
    end if;
  end loop;
  if v_sem > 1 then raise exception 'APP:Só um pagamento pode ficar sem valor.'; end if;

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
  v_total_c := round(v_total * 100)::bigint;

  -- pagamentos: fecham o total (o item sem valor recebe o restante). Total zero (clube) não gera pagamento.
  if v_total_c > 0 then
    if v_sem = 1 then
      v_resto := v_total_c - v_soma;
      if v_resto <= 0 then raise exception 'APP:Os valores informados passam do total da comanda.'; end if;
    elsif v_soma <> v_total_c then
      raise exception 'APP:Os pagamentos somam % centavos, mas o total da comanda é % centavos.', v_soma, v_total_c;
    end if;
    for v_pg in select * from jsonb_array_elements(p_pagamentos) loop
      v_valor := coalesce((v_pg->>'valorCentavos')::bigint, v_resto);
      v_pags := v_pags || jsonb_build_object('forma', v_pg->>'forma', 'centavos', v_valor);
      if not (v_pg->>'forma' = any (v_formas)) then v_formas := v_formas || (v_pg->>'forma'); end if;
    end loop;
  else
    v_formas := array[p_pagamentos->0->>'forma'];
  end if;
  v_forma_comanda := case when array_length(v_formas, 1) > 1 then 'misto' else v_formas[1] end;

  insert into comandas (tenant_id, agendamento_id, cliente_id, profissional_id, forma_pagamento, desconto, total,
                        desconto_centavos, total_centavos, created_by)
  values (p_tenant, p_agendamento, p_cliente, p_profissional, v_forma_comanda, v_desc + v_clube_total, v_total,
          round((v_desc + v_clube_total) * 100)::bigint, v_total_c, p_usuario)
  returning id into v_comanda;

  insert into comanda_pagamentos (tenant_id, comanda_id, forma, valor_centavos)
  select p_tenant, v_comanda, x->>'forma', (x->>'centavos')::bigint from jsonb_array_elements(v_pags) x;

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

revoke all on function fechar_comanda(uuid,uuid,uuid,uuid,uuid,jsonb,numeric,numeric,jsonb) from public, anon, authenticated;
grant execute on function fechar_comanda(uuid,uuid,uuid,uuid,uuid,jsonb,numeric,numeric,jsonb) to service_role;

-- 4) resumo_caixa: dinheiro vem dos pagamentos (uma comanda pode ter parte em dinheiro)
create or replace function resumo_caixa(p_tenant uuid, p_caixa uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_c caixas%rowtype; v_fim timestamptz;
  v_vendas bigint; v_estornos bigint; v_sup bigint; v_san bigint; v_desp bigint; v_formas jsonb;
begin
  select * into v_c from caixas where id = p_caixa and tenant_id = p_tenant;
  if not found then raise exception 'APP:Caixa não encontrado.'; end if;
  v_fim := coalesce(v_c.fechado_em, 'infinity');
  select coalesce(sum(p.valor_centavos), 0) into v_vendas
    from comanda_pagamentos p join comandas c on c.id = p.comanda_id
   where p.tenant_id = p_tenant and c.tenant_id = p_tenant and c.deleted_at is null and p.forma = 'dinheiro'
     and c.data_hora >= v_c.aberto_em and c.data_hora <= v_fim;
  select coalesce(sum(p.valor_centavos), 0) into v_estornos
    from comanda_pagamentos p join comandas c on c.id = p.comanda_id
   where p.tenant_id = p_tenant and c.tenant_id = p_tenant and c.deleted_at is null and p.forma = 'dinheiro'
     and c.estornada_em >= v_c.aberto_em and c.estornada_em <= v_fim;
  select coalesce(sum(valor_centavos) filter (where tipo = 'suprimento'), 0),
         coalesce(sum(valor_centavos) filter (where tipo = 'sangria'), 0),
         coalesce(sum(valor_centavos) filter (where tipo = 'despesa'), 0)
    into v_sup, v_san, v_desp from caixa_movimentos where tenant_id = p_tenant and caixa_id = p_caixa;
  select coalesce(jsonb_object_agg(forma, centavos), '{}'::jsonb) into v_formas from (
    select p.forma, sum(p.valor_centavos)::bigint as centavos
      from comanda_pagamentos p join comandas c on c.id = p.comanda_id
     where p.tenant_id = p_tenant and c.tenant_id = p_tenant and c.deleted_at is null and c.estornada_em is null
       and c.data_hora >= v_c.aberto_em and c.data_hora <= v_fim
     group by p.forma) f;
  return jsonb_build_object(
    'aberturaCentavos', v_c.abertura_centavos, 'vendasDinheiroCentavos', v_vendas,
    'estornosDinheiroCentavos', v_estornos, 'suprimentosCentavos', v_sup, 'sangriasCentavos', v_san,
    'despesasCentavos', v_desp,
    'esperadoCentavos', v_c.abertura_centavos + v_vendas - v_estornos + v_sup - v_san - v_desp,
    'porForma', v_formas);
end $$;
