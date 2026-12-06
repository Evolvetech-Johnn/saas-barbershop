-- ============================================================================
-- Barbearia SaaS — schema Postgres/Supabase (fonte única de verdade)
-- Substitui Prisma/SQLite e Mongoose/MongoDB. Rode no SQL editor do Supabase.
-- Multi-tenant via RLS: toda linha carrega tenant_id, isolada por policy.
-- ============================================================================

create extension if not exists "uuid-ossp";
create extension if not exists pgcrypto;

-- Torna o script seguro de rodar de novo do zero (ex: depois de um erro no
-- meio da primeira execução). "cascade" cuida da ordem das foreign keys.
drop table if exists caixa_movimentos cascade;
drop table if exists caixas cascade;
drop table if exists notificacoes cascade;
drop table if exists notificacoes_optout cascade;
drop table if exists movimentacoes_estoque cascade;
drop table if exists comanda_itens cascade;
drop table if exists comissoes cascade;
drop table if exists comandas cascade;
drop table if exists agendamentos cascade;
drop table if exists assinaturas_fidelidade cascade;
drop table if exists clientes cascade;
drop table if exists planos_fidelidade cascade;
drop table if exists produtos cascade;
drop table if exists servicos cascade;
drop table if exists profissionais cascade;
drop table if exists usuarios cascade;
drop table if exists faturas cascade;
drop table if exists assinaturas cascade;
drop table if exists planos_saas cascade;
drop table if exists conteudos_publicos cascade;
drop table if exists promocoes cascade;
drop table if exists tenants cascade;

-- ----------------------------------------------------------------------------
-- Tenants (barbearias) e planos SaaS
-- ----------------------------------------------------------------------------
create table tenants (
  id uuid primary key default uuid_generate_v4(),
  slug varchar not null unique,
  nome varchar not null,
  logo_url varchar,
  cor_acento varchar not null default '#3b82f6',
  plano_saas varchar not null default 'start' check (plano_saas in ('start','pro','premium','franquia')),
  status varchar not null default 'ativo' check (status in ('ativo','inativo','vencido')),
  data_criacao timestamptz not null default now(),
  data_vencimento_plano timestamptz not null,
  descricao_publica text,
  endereco varchar,
  telefone varchar,
  horario_funcionamento varchar,
  imagens_galeria text[] default '{}',
  onboarding_concluido boolean default false,
  stripe_customer_id varchar unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on tenants (status, plano_saas);

-- Catálogo de planos SaaS (Start/Pro/Premium) que o superadmin edita.
-- Distinto de `planos_fidelidade`, que é o plano de fidelidade que cada
-- barbearia (tenant) oferece aos próprios clientes.
create table planos_saas (
  id uuid primary key default uuid_generate_v4(),
  codigo varchar not null unique check (codigo in ('start','pro','premium','franquia')),
  nome varchar not null,
  preco numeric(10,2) not null check (preco >= 0),
  limite_profissionais int,
  limite_servicos int,
  limite_clientes int,
  recursos text[] default '{}',
  ativo boolean not null default true,
  stripe_price_id varchar,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Billing: assinatura Stripe por tenant (1:1 com a tela "Faturamento SaaS")
create table assinaturas (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id) unique,
  stripe_subscription_id varchar unique,
  stripe_price_id varchar,
  status varchar not null default 'trialing' check (status in ('trialing','active','past_due','canceled','unpaid')),
  periodo_atual_fim timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table faturas (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  stripe_invoice_id varchar unique,
  valor numeric(10,2) not null,
  status varchar not null check (status in ('paga','aberta','vencida','cancelada')),
  vencimento timestamptz not null,
  pago_em timestamptz,
  created_at timestamptz not null default now()
);
create index on faturas (tenant_id, vencimento);

-- ----------------------------------------------------------------------------
-- Usuários (login) e Profissionais (equipe)
-- ----------------------------------------------------------------------------
create table usuarios (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  email varchar not null,
  senha_hash varchar not null,
  nome varchar not null,
  papel varchar not null default 'cliente' check (papel in ('admin','profissional','recepcao','cliente')),
  ativo boolean not null default true,
  foto_url varchar,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, email)
);
create index on usuarios (tenant_id, papel, ativo);

create table profissionais (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  usuario_id uuid references usuarios(id),
  nome varchar not null,
  especialidade text[] default '{}',
  cor varchar not null default '#6366f1',
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on profissionais (tenant_id, ativo);

-- ----------------------------------------------------------------------------
-- Catálogo: serviços, produtos, planos de fidelidade
-- ----------------------------------------------------------------------------
create table servicos (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  nome varchar not null,
  preco numeric(10,2) not null check (preco >= 0),
  duracao_minutos int not null default 30 check (duracao_minutos >= 1),
  comissao_percentual numeric(5,2) check (comissao_percentual between 0 and 100),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on servicos (tenant_id, ativo);

create table produtos (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  nome varchar not null,
  categoria varchar not null,
  preco numeric(10,2) not null check (preco >= 0),
  custo numeric(10,2) not null check (custo >= 0),
  quantidade int not null default 0 check (quantidade >= 0),
  quantidade_minima int not null default 5 check (quantidade_minima >= 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on produtos (tenant_id, categoria, ativo);

create table planos_fidelidade (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  nome varchar not null,
  descricao text not null,
  preco_mensal numeric(10,2) not null check (preco_mensal >= 0),
  beneficios text[] default '{}',
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on planos_fidelidade (tenant_id, ativo);

-- ----------------------------------------------------------------------------
-- Clientes
-- ----------------------------------------------------------------------------
create table clientes (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  nome varchar not null,
  telefone varchar not null,
  email varchar,
  data_nascimento date,
  observacoes text,
  plano_fidelidade_id uuid references planos_fidelidade(id),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on clientes (tenant_id, telefone);
create index on clientes (tenant_id, ativo);

-- Assinatura de cliente a um plano de fidelidade (distinto da tabela
-- `assinaturas`, que é o billing SaaS do tenant na Stripe)
create table assinaturas_fidelidade (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  cliente_id uuid not null references clientes(id),
  plano_fidelidade_id uuid not null references planos_fidelidade(id),
  data_inicio timestamptz not null default now(),
  data_fim timestamptz,
  status varchar not null default 'ativo' check (status in ('ativo','cancelado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index assinaturas_fidelidade_ativa_unica on assinaturas_fidelidade (tenant_id, cliente_id) where status = 'ativo';

-- ----------------------------------------------------------------------------
-- Agendamentos
-- ----------------------------------------------------------------------------
create table agendamentos (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  profissional_id uuid not null references profissionais(id),
  cliente_id uuid references clientes(id),
  servico_id uuid not null references servicos(id),
  data_hora timestamptz not null,
  duracao_minutos int not null default 30 check (duracao_minutos >= 1),
  status varchar not null default 'confirmado' check (status in ('confirmado','concluido','faltou','cancelado')),
  observacoes text,
  cliente_nome varchar not null,
  cliente_telefone varchar not null,
  cliente_email varchar,
  created_by uuid references usuarios(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
-- (índice único antigo substituído pela constraint agendamentos_sem_sobreposicao, ver 0002)
create index on agendamentos (tenant_id, status, data_hora);

-- ----------------------------------------------------------------------------
-- Comandas (venda: serviços + produtos) e itens
-- ----------------------------------------------------------------------------
create table comandas (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  agendamento_id uuid references agendamentos(id),
  cliente_id uuid references clientes(id),
  profissional_id uuid not null references profissionais(id),
  forma_pagamento varchar not null check (forma_pagamento in ('dinheiro','pix','cartao_credito','cartao_debito')),
  desconto numeric(10,2) not null default 0 check (desconto >= 0),
  total numeric(10,2) not null check (total >= 0),
  data_hora timestamptz not null default now(),
  created_by uuid references usuarios(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index on comandas (tenant_id, data_hora);
create index on comandas (tenant_id, profissional_id, data_hora);

create table comanda_itens (
  id uuid primary key default uuid_generate_v4(),
  comanda_id uuid not null references comandas(id) on delete cascade,
  tipo varchar not null check (tipo in ('servico','produto')),
  item_id uuid not null,
  nome varchar not null,
  quantidade int not null default 1 check (quantidade >= 1),
  preco_unitario numeric(10,2) not null check (preco_unitario >= 0)
);
create index on comanda_itens (comanda_id);

-- ----------------------------------------------------------------------------
-- Comissões
-- ----------------------------------------------------------------------------
create table comissoes (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  comanda_id uuid not null references comandas(id),
  profissional_id uuid not null references profissionais(id),
  valor numeric(10,2) not null check (valor >= 0),
  percentual numeric(5,2) not null check (percentual between 0 and 100),
  status varchar not null default 'pendente' check (status in ('pendente','paga')),
  data_hora timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on comissoes (tenant_id, profissional_id, data_hora);

-- ----------------------------------------------------------------------------
-- Conteúdo público e promoções (site institucional)
-- ----------------------------------------------------------------------------
create table promocoes (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  titulo varchar not null,
  descricao text not null,
  destaque boolean default false,
  imagem_url varchar,
  data_inicio timestamptz not null,
  data_fim timestamptz not null,
  ativo boolean default true,
  is_sugestao boolean default false,
  desconto_sugerido int,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table conteudos_publicos (
  id uuid primary key default uuid_generate_v4(),
  tenant_id uuid not null references tenants(id),
  titulo varchar not null,
  resumo text not null,
  categoria varchar not null,
  conteudo_completo text,
  imagem_url varchar,
  data_publicacao timestamptz not null,
  ativo boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- ============================================================================
-- RLS — isolamento multi-tenant real
-- O backend Fastify autentica com a service_role key (bypassa RLS) e filtra
-- por tenant_id no código; RLS aqui é a rede de segurança caso alguma query
-- vaze sem o filtro, ou se o Supabase client anon for usado diretamente.
-- Para leitura pública (site institucional) via anon key, liberamos SELECT.
-- ============================================================================
alter table tenants enable row level security;
alter table planos_saas enable row level security;
alter table assinaturas enable row level security;
alter table faturas enable row level security;
alter table usuarios enable row level security;
alter table profissionais enable row level security;
alter table servicos enable row level security;
alter table produtos enable row level security;
alter table planos_fidelidade enable row level security;
alter table clientes enable row level security;
alter table agendamentos enable row level security;
alter table comandas enable row level security;
alter table comanda_itens enable row level security;
alter table comissoes enable row level security;
alter table assinaturas_fidelidade enable row level security;
alter table promocoes enable row level security;
alter table conteudos_publicos enable row level security;

-- service_role sempre passa (usado pelo backend). Anon só lê o necessário
-- para a página pública de agendamento/institucional.
create policy "anon leitura publica tenants" on tenants for select to anon using (deleted_at is null);
create policy "anon leitura publica servicos" on servicos for select to anon using (ativo and deleted_at is null);
create policy "anon leitura publica profissionais" on profissionais for select to anon using (ativo and deleted_at is null);
create policy "anon leitura publica promocoes" on promocoes for select to anon using (ativo);
create policy "anon leitura publica conteudos" on conteudos_publicos for select to anon using (ativo);
create policy "anon cria agendamento" on agendamentos for insert to anon with check (true);

-- ============================================================================
-- Seed: catálogo inicial de planos SaaS (editável depois pelo superadmin)
-- ============================================================================
insert into planos_saas (codigo, nome, preco, limite_profissionais, limite_servicos, limite_clientes, recursos) values
  ('start', 'Start', 49.90, 2, 10, 100, array['Agenda Online Simplificada','Até 2 Profissionais','Até 10 Serviços','Relatórios Básicos de Faturamento']),
  ('pro', 'Pro', 99.90, 5, null, null, array['Tudo do Plano Start','Até 5 Profissionais','Serviços e Clientes Ilimitados','Módulo de Estoque e Produtos','Módulo de Comissões Avançado']),
  ('premium', 'Premium', 199.90, null, null, null, array['Tudo do Plano Pro','Profissionais Ilimitados','Planos de Fidelidade / Assinaturas','Relatórios e BI Avançado','Suporte Prioritário']),
  ('franquia', 'Franquia / Rede', 349.90, null, null, null, array['Tudo do Plano Premium','Suporte para múltiplas filiais (uma unidade por cadastro)','Gerente de conta dedicado','Relatórios consolidados sob demanda','Onboarding assistido por unidade'])
on conflict (codigo) do nothing;

-- ============================================================================
-- 0002_comanda_atomica_estoque (espelho de supabase/migrations/0002_comanda_atomica_estoque.sql)
-- ============================================================================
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

-- ============================================================================
-- 0003 (espelho de supabase/migrations/0003_lembretes_privacidade_limites_caixa.sql)
-- ============================================================================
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

-- Dinheiro também não se apaga (migration 0004). Vale para a service_role.
create or replace function trg_financeiro_sem_delete() returns trigger language plpgsql as $$
begin
  raise exception 'Registro financeiro não pode ser apagado: lance um estorno ou um novo lançamento.';
end $$;
drop trigger if exists comandas_sem_delete on comandas;
create trigger comandas_sem_delete before delete on comandas for each row execute function trg_financeiro_sem_delete();
drop trigger if exists comanda_itens_sem_delete on comanda_itens;
create trigger comanda_itens_sem_delete before delete on comanda_itens for each row execute function trg_financeiro_sem_delete();
drop trigger if exists comissoes_sem_delete on comissoes;
create trigger comissoes_sem_delete before delete on comissoes for each row execute function trg_financeiro_sem_delete();
drop trigger if exists caixas_sem_delete on caixas;
create trigger caixas_sem_delete before delete on caixas for each row execute function trg_financeiro_sem_delete();
drop trigger if exists caixa_movimentos_sem_delete on caixa_movimentos;
create trigger caixa_movimentos_sem_delete before delete on caixa_movimentos for each row execute function trg_financeiro_sem_delete();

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

-- ============================================================================
-- 0005 (espelho de supabase/migrations/0005_comanda_pagamentos.sql)
-- ============================================================================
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

-- ============================================================================
-- 0006 (espelho de supabase/migrations/0006_purga_notificacoes.sql)
-- ============================================================================
-- 0006: retenção da fila de notificações.
-- Apaga notificações já encerradas (enviada, falhou, ignorada) de agendamentos que passaram há mais de N dias.
-- Não apaga: pendente/enviando; notificação de agendamento futuro ou recente (evita reenviar confirmação se o
-- agendamento for reativado); notificacoes_optout (registro de recusa, deve ser mantido).
-- Prazo padrão 90 dias, mínimo 30. É valor técnico provisório: o prazo definitivo é decisão jurídica (ver PROGRESS.md).
-- Lote de até 1000 por chamada, para não segurar lock; o agendador chama a cada 15 min.
-- Idempotente. Só adiciona função e índice.

create index if not exists notificacoes_status_agendamento on notificacoes (status, agendamento_id);

create or replace function purgar_notificacoes(p_dias int default 90) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if p_dias is null or p_dias < 30 then raise exception 'APP:Prazo de retenção mínimo é 30 dias.'; end if;
  with alvo as (
    select n.id from notificacoes n
      join agendamentos a on a.id = n.agendamento_id and a.tenant_id = n.tenant_id
     where n.status in ('enviada','falhou','ignorada')
       and a.data_hora < now() - make_interval(days => p_dias)
     limit 1000
  )
  delete from notificacoes n using alvo where n.id = alvo.id;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function purgar_notificacoes(int) from public, anon, authenticated;
grant execute on function purgar_notificacoes(int) to service_role;
