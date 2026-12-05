-- 0003: aceite no agendamento, fila de lembretes por e-mail, descadastro, limites do plano,
-- resumo de retorno dos clientes e caixa diário (dinheiro em centavos, movimentos insert-only).
-- Idempotente e não destrutiva. Aplicar depois da 0002 e ANTES de publicar o backend novo.

-- ---------------------------------------------------------------------------
-- Aceite do aviso de privacidade no agendamento público (gravado junto da reserva)
-- ---------------------------------------------------------------------------
alter table agendamentos add column if not exists aviso_versao varchar;
alter table agendamentos add column if not exists aviso_aceito_em timestamptz;

-- ---------------------------------------------------------------------------
-- Fila de notificações e descadastro
-- ---------------------------------------------------------------------------
create table if not exists notificacoes_optout (
  tenant_id uuid not null references tenants(id),
  email varchar not null check (email = lower(email)),
  created_at timestamptz not null default now(),
  primary key (tenant_id, email)
);
alter table notificacoes_optout enable row level security;

create table if not exists notificacoes (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  agendamento_id uuid not null references agendamentos(id) on delete cascade,
  tipo varchar not null check (tipo in ('confirmacao','lembrete_24h','lembrete_2h','cancelamento')),
  agendar_para timestamptz not null,
  status varchar not null default 'pendente' check (status in ('pendente','enviando','enviada','falhou','ignorada')),
  tentativas int not null default 0,
  travada_ate timestamptz,
  enviada_em timestamptz,
  erro varchar,
  dedupe_key varchar not null unique,
  created_at timestamptz not null default now()
);
create index if not exists notificacoes_fila on notificacoes (status, agendar_para);
create index if not exists notificacoes_agendamento on notificacoes (tenant_id, agendamento_id);
alter table notificacoes enable row level security;

create or replace function enfileirar_notificacao(p_tenant uuid, p_agendamento uuid, p_tipo text, p_quando timestamptz, p_inicio timestamptz)
returns void language sql security definer set search_path = public as $$
  insert into notificacoes (tenant_id, agendamento_id, tipo, agendar_para, dedupe_key)
  values (p_tenant, p_agendamento, p_tipo, p_quando, p_agendamento || ':' || p_tipo || ':' || extract(epoch from p_inicio)::bigint)
  on conflict (dedupe_key) do update
     set status = 'pendente', agendar_para = excluded.agendar_para, tentativas = 0, travada_ate = null, erro = null
   where notificacoes.status = 'ignorada';
$$;

create or replace function trg_agendamento_notifica() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_ativo boolean := new.status = 'confirmado' and new.deleted_at is null;
  v_cancelou boolean := false;
  v_refazer boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_cancelou := (new.status = 'cancelado' or new.deleted_at is not null)
                  and old.status <> 'cancelado' and old.deleted_at is null;
    v_refazer := v_ativo and (new.data_hora is distinct from old.data_hora
                  or new.cliente_email is distinct from old.cliente_email
                  or old.status = 'cancelado');
    if not (v_cancelou or v_refazer) then return new; end if;
    update notificacoes set status = 'ignorada'
     where agendamento_id = new.id and tenant_id = new.tenant_id and status = 'pendente';
  end if;

  -- só quem aceitou o aviso de privacidade recebe e-mail (reserva feita no balcão fica sem)
  if new.aviso_versao is null or coalesce(new.cliente_email, '') = '' or new.data_hora <= now() then return new; end if;

  if v_cancelou then
    perform enfileirar_notificacao(new.tenant_id, new.id, 'cancelamento', now(), new.data_hora);
  elsif v_ativo then
    perform enfileirar_notificacao(new.tenant_id, new.id, 'confirmacao', now(), new.data_hora);
    if new.data_hora - interval '24 hours' > now() then
      perform enfileirar_notificacao(new.tenant_id, new.id, 'lembrete_24h', new.data_hora - interval '24 hours', new.data_hora);
    end if;
    if new.data_hora - interval '2 hours' > now() then
      perform enfileirar_notificacao(new.tenant_id, new.id, 'lembrete_2h', new.data_hora - interval '2 hours', new.data_hora);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists agendamento_notifica on agendamentos;
create trigger agendamento_notifica after insert or update on agendamentos
  for each row execute function trg_agendamento_notifica();

-- O banco decide quem ainda deve receber NA HORA DE ENVIAR.
create or replace function claim_notificacoes(p_limite int)
returns table (
  id uuid, tenant_id uuid, agendamento_id uuid, tipo varchar, cliente_nome varchar, cliente_email varchar,
  data_hora timestamptz, barbearia varchar, profissional varchar, servico varchar
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  update notificacoes n set status = 'ignorada'
    from agendamentos a, tenants t
   where a.id = n.agendamento_id and t.id = n.tenant_id
     and ((n.status = 'pendente' and n.agendar_para <= now()) or (n.status = 'enviando' and n.travada_ate < now()))
     and (
       t.status <> 'ativo' or t.deleted_at is not null
       or coalesce(a.cliente_email, '') = ''
       or exists (select 1 from notificacoes_optout o where o.tenant_id = n.tenant_id and o.email = lower(a.cliente_email))
       or a.data_hora <= now()
       or (n.tipo = 'cancelamento' and a.status <> 'cancelado' and a.deleted_at is null)
       or (n.tipo <> 'cancelamento' and (a.status <> 'confirmado' or a.deleted_at is not null))
     );

  return query
  with alvo as (
    select f.id from notificacoes f
     where (f.status = 'pendente' and f.agendar_para <= now()) or (f.status = 'enviando' and f.travada_ate < now())
     order by f.agendar_para
     limit greatest(1, least(p_limite, 100))
     for update skip locked
  ), pegos as (
    update notificacoes n set status = 'enviando', tentativas = n.tentativas + 1, travada_ate = now() + interval '5 minutes'
      from alvo where n.id = alvo.id
    returning n.id, n.tenant_id, n.agendamento_id, n.tipo
  )
  select p.id, p.tenant_id, p.agendamento_id, p.tipo, a.cliente_nome, a.cliente_email, a.data_hora, t.nome, pr.nome, s.nome
    from pegos p
    join agendamentos a on a.id = p.agendamento_id and a.tenant_id = p.tenant_id
    join tenants t on t.id = p.tenant_id
    join profissionais pr on pr.id = a.profissional_id
    join servicos s on s.id = a.servico_id;
end $$;

create or replace function concluir_notificacao(p_id uuid, p_ok boolean, p_definitivo boolean, p_erro text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update notificacoes set
    status = case when p_ok then 'enviada' when p_definitivo or tentativas >= 5 then 'falhou' else 'pendente' end,
    enviada_em = case when p_ok then now() end,
    agendar_para = case when p_ok then agendar_para else now() + (power(2, tentativas) * interval '1 minute') end,
    travada_ate = null,
    erro = case when p_ok then null else left(p_erro, 200) end
  where id = p_id and status = 'enviando';
end $$;

-- ---------------------------------------------------------------------------
-- Limites do plano (valem para qualquer caminho de escrita, inclusive service_role)
-- ---------------------------------------------------------------------------
create or replace function trg_limite_plano() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_limite int; v_usados int;
begin
  if new.deleted_at is not null then return new; end if;
  if tg_op = 'UPDATE' and old.deleted_at is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext(new.tenant_id::text || tg_table_name));
  select case tg_table_name
           when 'profissionais' then p.limite_profissionais
           when 'servicos' then p.limite_servicos
           else p.limite_clientes end
    into v_limite
    from tenants t join planos_saas p on p.codigo = t.plano_saas
   where t.id = new.tenant_id;
  if v_limite is null then return new; end if;
  execute format('select count(*) from %I where tenant_id = $1 and deleted_at is null', tg_table_name)
    into v_usados using new.tenant_id;
  if v_usados >= v_limite then
    raise exception 'APP:Limite de % do seu plano atingido (%). Faça upgrade para cadastrar mais.',
      case tg_table_name when 'servicos' then 'serviços' else tg_table_name end, v_limite;
  end if;
  return new;
end $$;
drop trigger if exists limite_plano on profissionais;
create trigger limite_plano before insert or update on profissionais for each row execute function trg_limite_plano();
drop trigger if exists limite_plano on servicos;
create trigger limite_plano before insert or update on servicos for each row execute function trg_limite_plano();
drop trigger if exists limite_plano on clientes;
create trigger limite_plano before insert or update on clientes for each row execute function trg_limite_plano();

-- ---------------------------------------------------------------------------
-- Retorno dos clientes: visitas (dias distintos), última visita e ciclo médio
-- ---------------------------------------------------------------------------
create or replace function telefone_normalizado(p text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '')
$$;

create or replace function resumo_clientes(p_tenant uuid)
returns table (cliente_id uuid, atendimentos int, ultimo date, ciclo_dias int)
language sql stable security definer set search_path = public as $$
  with visitas as (
    select c.id as cliente_id, (a.data_hora at time zone 'America/Sao_Paulo')::date as dia
      from clientes c
      join agendamentos a on a.tenant_id = c.tenant_id
       and (a.cliente_id = c.id or (a.cliente_id is null and telefone_normalizado(a.cliente_telefone) = telefone_normalizado(c.telefone)))
     where c.tenant_id = p_tenant and c.deleted_at is null and a.deleted_at is null and a.status = 'concluido'
    union
    select m.cliente_id, (m.data_hora at time zone 'America/Sao_Paulo')::date
      from comandas m
     where m.tenant_id = p_tenant and m.cliente_id is not null and m.deleted_at is null and m.estornada_em is null
  )
  select v.cliente_id, count(*)::int, max(v.dia),
         case when count(*) > 1 then round((max(v.dia) - min(v.dia))::numeric / (count(*) - 1))::int end
    from visitas v group by v.cliente_id
$$;

-- ---------------------------------------------------------------------------
-- Caixa diário (centavos inteiros; movimentos insert-only; caixa fechado é imutável)
-- ---------------------------------------------------------------------------
create table if not exists caixas (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  aberto_por uuid references usuarios(id),
  aberto_em timestamptz not null default now(),
  abertura_centavos bigint not null check (abertura_centavos >= 0),
  fechado_por uuid references usuarios(id),
  fechado_em timestamptz,
  esperado_centavos bigint,
  contado_centavos bigint check (contado_centavos >= 0),
  diferenca_centavos bigint,
  observacao text
);
create unique index if not exists caixas_um_aberto on caixas (tenant_id) where fechado_em is null;
create index if not exists caixas_historico on caixas (tenant_id, aberto_em);
alter table caixas enable row level security;

create table if not exists caixa_movimentos (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  caixa_id uuid not null references caixas(id),
  tipo varchar not null check (tipo in ('suprimento','sangria','despesa')),
  valor_centavos bigint not null check (valor_centavos > 0),
  descricao varchar not null,
  created_by uuid references usuarios(id),
  created_at timestamptz not null default now()
);
create index if not exists caixa_movimentos_caixa on caixa_movimentos (tenant_id, caixa_id, created_at);
alter table caixa_movimentos enable row level security;

create or replace function trg_caixa_imutavel() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'caixa_movimentos' then
    raise exception 'Movimento de caixa não pode ser alterado: lance um novo.';
  end if;
  if old.fechado_em is not null then raise exception 'Caixa fechado não pode ser alterado.'; end if;
  return new;
end $$;
drop trigger if exists caixas_imutavel on caixas;
create trigger caixas_imutavel before update on caixas for each row execute function trg_caixa_imutavel();
drop trigger if exists caixa_movimentos_imutavel on caixa_movimentos;
create trigger caixa_movimentos_imutavel before update on caixa_movimentos for each row execute function trg_caixa_imutavel();

-- Esperado em dinheiro = abertura + vendas em dinheiro - estornos em dinheiro + suprimentos - sangrias - despesas
create or replace function resumo_caixa(p_tenant uuid, p_caixa uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_c caixas%rowtype; v_fim timestamptz;
  v_vendas bigint; v_estornos bigint; v_sup bigint; v_san bigint; v_desp bigint; v_formas jsonb;
begin
  select * into v_c from caixas where id = p_caixa and tenant_id = p_tenant;
  if not found then raise exception 'APP:Caixa não encontrado.'; end if;
  v_fim := coalesce(v_c.fechado_em, 'infinity');
  select coalesce(sum(round(total * 100)), 0) into v_vendas from comandas
   where tenant_id = p_tenant and deleted_at is null and forma_pagamento = 'dinheiro'
     and data_hora >= v_c.aberto_em and data_hora <= v_fim;
  select coalesce(sum(round(total * 100)), 0) into v_estornos from comandas
   where tenant_id = p_tenant and deleted_at is null and forma_pagamento = 'dinheiro'
     and estornada_em >= v_c.aberto_em and estornada_em <= v_fim;
  select coalesce(sum(valor_centavos) filter (where tipo = 'suprimento'), 0),
         coalesce(sum(valor_centavos) filter (where tipo = 'sangria'), 0),
         coalesce(sum(valor_centavos) filter (where tipo = 'despesa'), 0)
    into v_sup, v_san, v_desp from caixa_movimentos where tenant_id = p_tenant and caixa_id = p_caixa;
  select coalesce(jsonb_object_agg(forma_pagamento, centavos), '{}'::jsonb) into v_formas from (
    select forma_pagamento, sum(round(total * 100))::bigint as centavos from comandas
     where tenant_id = p_tenant and deleted_at is null and estornada_em is null
       and data_hora >= v_c.aberto_em and data_hora <= v_fim
     group by forma_pagamento) f;
  return jsonb_build_object(
    'aberturaCentavos', v_c.abertura_centavos, 'vendasDinheiroCentavos', v_vendas,
    'estornosDinheiroCentavos', v_estornos, 'suprimentosCentavos', v_sup, 'sangriasCentavos', v_san,
    'despesasCentavos', v_desp,
    'esperadoCentavos', v_c.abertura_centavos + v_vendas - v_estornos + v_sup - v_san - v_desp,
    'porForma', v_formas);
end $$;

create or replace function abrir_caixa(p_tenant uuid, p_usuario uuid, p_abertura bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_abertura is null or p_abertura < 0 then raise exception 'APP:Valor de abertura inválido.'; end if;
  perform 1 from caixas where tenant_id = p_tenant and fechado_em is null;
  if found then raise exception 'APP:Já existe um caixa aberto.'; end if;
  insert into caixas (tenant_id, aberto_por, abertura_centavos) values (p_tenant, p_usuario, p_abertura) returning id into v_id;
  return v_id;
end $$;

create or replace function lancar_caixa(p_tenant uuid, p_usuario uuid, p_tipo text, p_valor bigint, p_descricao text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_caixa uuid; v_id uuid;
begin
  if p_tipo not in ('suprimento','sangria','despesa') then raise exception 'APP:Tipo de lançamento inválido.'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'APP:Valor inválido.'; end if;
  if length(trim(coalesce(p_descricao, ''))) < 3 then raise exception 'APP:Descreva o lançamento.'; end if;
  select id into v_caixa from caixas where tenant_id = p_tenant and fechado_em is null for update;
  if not found then raise exception 'APP:Abra o caixa antes de lançar.'; end if;
  if p_tipo <> 'suprimento' and p_valor > (resumo_caixa(p_tenant, v_caixa)->>'esperadoCentavos')::bigint then
    raise exception 'APP:Não há dinheiro suficiente no caixa.';
  end if;
  insert into caixa_movimentos (tenant_id, caixa_id, tipo, valor_centavos, descricao, created_by)
  values (p_tenant, v_caixa, p_tipo, p_valor, left(trim(p_descricao), 200), p_usuario) returning id into v_id;
  return v_id;
end $$;

create or replace function fechar_caixa(p_tenant uuid, p_usuario uuid, p_contado bigint, p_observacao text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_caixa uuid; v_esperado bigint;
begin
  if p_contado is null or p_contado < 0 then raise exception 'APP:Informe o valor contado.'; end if;
  select id into v_caixa from caixas where tenant_id = p_tenant and fechado_em is null for update;
  if not found then raise exception 'APP:Não há caixa aberto.'; end if;
  v_esperado := (resumo_caixa(p_tenant, v_caixa)->>'esperadoCentavos')::bigint;
  if p_contado <> v_esperado and length(trim(coalesce(p_observacao, ''))) < 3 then
    raise exception 'APP:Explique a diferença na observação.';
  end if;
  update caixas set fechado_em = now(), fechado_por = p_usuario, esperado_centavos = v_esperado,
         contado_centavos = p_contado, diferenca_centavos = p_contado - v_esperado,
         observacao = nullif(left(trim(coalesce(p_observacao, '')), 500), '')
   where id = v_caixa;
  return v_caixa;
end $$;

-- só o backend (service_role) executa
revoke all on function enfileirar_notificacao(uuid,uuid,text,timestamptz,timestamptz) from public, anon, authenticated;
revoke all on function claim_notificacoes(int) from public, anon, authenticated;
revoke all on function concluir_notificacao(uuid,boolean,boolean,text) from public, anon, authenticated;
revoke all on function resumo_clientes(uuid) from public, anon, authenticated;
revoke all on function resumo_caixa(uuid,uuid) from public, anon, authenticated;
revoke all on function abrir_caixa(uuid,uuid,bigint) from public, anon, authenticated;
revoke all on function lancar_caixa(uuid,uuid,text,bigint,text) from public, anon, authenticated;
revoke all on function fechar_caixa(uuid,uuid,bigint,text) from public, anon, authenticated;
grant execute on function claim_notificacoes(int) to service_role;
grant execute on function concluir_notificacao(uuid,boolean,boolean,text) to service_role;
grant execute on function resumo_clientes(uuid) to service_role;
grant execute on function resumo_caixa(uuid,uuid) to service_role;
grant execute on function abrir_caixa(uuid,uuid,bigint) to service_role;
grant execute on function lancar_caixa(uuid,uuid,text,bigint,text) to service_role;
grant execute on function fechar_caixa(uuid,uuid,bigint,text) to service_role;

-- Nenhum registro muda de barbearia (defesa caso o backend deixe passar tenant_id).
create or replace function trg_tenant_fixo() returns trigger language plpgsql as $$
begin
  if new.tenant_id is distinct from old.tenant_id then raise exception 'tenant_id não pode ser alterado.'; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['usuarios','profissionais','servicos','clientes','agendamentos','produtos','planos_fidelidade','assinaturas_fidelidade','comandas','comissoes','promocoes','conteudos_publicos','caixas','caixa_movimentos','notificacoes'] loop
    execute format('drop trigger if exists %I on %I', t || '_tenant_fixo', t);
    execute format('create trigger %I before update of tenant_id on %I for each row execute function trg_tenant_fixo()', t || '_tenant_fixo', t);
  end loop;
end $$;
