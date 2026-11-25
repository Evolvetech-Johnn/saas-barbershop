# PROGRESS — Barbearia SaaS

Regras do projeto: `CLAUDE.md`. Contexto e armadilhas: `HANDOFF.md`. Plano de referência (copiado do AgilizaMed/Medicare): `docs/` e o blueprint em `D:\Evolvetech\Webdesign\Projetos\clinica-agiliza-med\web\docs\product\blueprint-barbearias.md`.
`docs/PROGRESSO.md` é o checklist antigo das fases de UI; este arquivo é o vivo.

## Estado atual
Decisão (2026-11-25): **reforçar o projeto atual** (Fastify + React + Supabase), sem migrar para Next. Etapa 1 = Fundação.

## Fundação (2026-11-25)
- [x] `CLAUDE.md` com regras permanentes adaptadas à stack (isolamento no código, `service_role`)
- [x] Agente `conformidade-lgpd` adaptado (`.claude/agents/`)
- [x] `server/src/lib/env.ts`: valida variáveis no boot (falha em produção), remove o fallback `'supersecret'` do JWT
- [x] `server/src/architecture.test.ts`: toda rota (68) é protegida ou está na lista de públicas; `x-tenant-id` só em rotas públicas; sem fallback de segredo; slugs reservados
- [x] `supabase/migrations/` com baseline e regra de versionamento
Verificado: `tsc --noEmit` (server) e `npm test` no server (42 testes backend + 11 frontend). **Não verificado:** frontend, deploy no Render com o novo `assertEnv`.

## Pendências de segurança (achadas em 2026-11-25; 1, 2 e 4 corrigidas no código)
1. ~~Escalada de privilégio~~ **Corrigida em 2026-11-25 (código; falta deploy).** `requirePlatformAdmin` exige papel `admin` + claim `platform: true`, emitida só para usuários do tenant `plataforma-admin` (`lib/platform.ts`); `/auth/admin-login` agora busca só nesse tenant; `/auth/refresh` recalcula a claim no banco; o slug `plataforma-admin` virou reservado. 7 testes novos. Efeito: tokens de superadmin antigos perdem acesso até novo login. Resta: `GET /superadmin/planos` segue com `requireAuth` (catálogo, leitura).
2. ~~`GET /tenants` público vazava tudo~~ **Corrigido (código; falta deploy).** Rotas públicas devolvem só campos de vitrine (`lib/tenantView.ts`); lista pública só com tenants `ativo` e sem `plataforma-admin`; o dono (ou superadmin) recebe a visão completa, sem `stripeCustomerId`. Achado extra no mesmo ponto: `PUT /tenants/:id` repassava o body inteiro, então o dono podia mudar o próprio `planoSaas`, `status` e `dataVencimentoPlano` — agora só campos editáveis (whitelist). Frontend: `AppRoutes` busca o tenant do usuário logado por id. Resta: o seletor de barbearias do `OnboardingPage` ainda lista todas as públicas (resquício do mock; só nome e cor).
3. **Senha `admin123`** do superadmin: removida do `HANDOFF.md`, mas **ainda ativa em produção** (e no `seed.ts`): trocar.
4. ~~Rotas devolviam `error.message` ao cliente~~ **Corrigido (código; falta deploy).** `lib/httpError.ts`: `AppError` (mensagem de negócio, pode ir ao cliente) e `sendError` (loga no servidor, responde genérico). ~70 handlers migrados; 8 erros de negócio viraram `AppError` (conflito de horário 409, assinatura duplicada, slug reservado 400, Stripe sem price 422). `setErrorHandler` global cobre ZodError e 4xx do Fastify; webhook da Stripe não ecoa mais o erro. Teste-guarda proíbe `error.message` em `reply.send`. Obs.: o frontend só lê o status HTTP, então não há mudança de UX.
5. `/auth/refresh` e JWT de 1 h/7 d sem revogação; `x-tenant-id` aceito para agendar sem validar que o tenant existe/está ativo (verificar).
6. Rate limit global 100/min por IP; login 5/min já existe.

## Etapa 2 — Fase 0 + comanda/comissão (2026-11-25) — código pronto, **migration 0002 não aplicada**
Plano: `docs/plano-venda-saas.md`. Ver também tabela em `supabase/migrations/README.md`.
- [x] Papéis: `requireStaff`/`requireDesk`/`requireAdmin` em todas as rotas privadas (só `/superadmin/planos` usa `requireAuth`); barbeiro só vê a própria agenda, comandas e comissões (`lib/scope.ts`); teste-guarda novo.
- [x] `fechar_comanda` (RPC transacional): preço/comissão do catálogo, total recalculado, desconto com teto por papel (admin livre, demais 20%), baixa de estoque, comissão por regra (serviço: `comissao_padrao_percentual` do tenant ou do serviço; produto: `produtos.comissao_percentual`, padrão 0), cliente do clube não paga serviço. `estornar_comanda` e `movimentar_estoque`. Comanda sem PUT/DELETE; comissão sem DELETE; triggers de imutabilidade no banco.
- [x] Agendamento: payload por zod, duração do serviço, tenant ativo, janela de datas, limite de 3 reservas abertas por telefone, honeypot, telefone normalizado, `PUT` com whitelist, slots em fuso de Brasília (antes usava o fuso do servidor, UTC no Render), exclusion constraint anti-sobreposição.
- [x] `Repo.update` não deixa o body trocar `tenantId`/`id`. `/api/health` checa o banco.
- [x] Frontend: menu e dashboard só para admin; comanda fechada abre em modo leitura (`ComandaDetalheModal`) com botão **Estornar** (só admin, motivo obrigatório, confirmação).
- [x] Testes de banco (PGlite, Postgres real em memória com o `supabase-schema.sql`): `server/src/db-test/financeiro.db.test.ts` (19 casos: comissão, desconto, clube, estoque, atomicidade, estorno, imutabilidade, anti-sobreposição, **ids de outro tenant em toda RPC**). `tenantQueries.test.ts`: toda query em tabela de tenant filtra `tenant_id`; toda rota `create` injeta o tenantId do JWT. `npm test` do server agora usa `--experimental-vm-modules` (exigência do PGlite).
- [x] Achados pelos testes: o índice `agendamentos_slot_unico` bloqueava reagendar horário cancelado só por status (removido na 0002); `UsuarioService.getAdminByEmail` era código morto que buscava admin em qualquer tenant (removido).
Verificado: `tsc` (raiz e server), `lint`, `build`, 79 testes backend + 11 frontend; a migration 0002 roda num Postgres (PGlite). **Não verificado:** Supabase de produção, o fluxo no navegador (inclui o botão de estorno), o deploy.
Pendente da etapa: aplicar 0002 (rodar antes a consulta de sobreposição do cabeçalho); trocar a senha do superadmin e o `JWT_PRIVATE_KEY` (ação sua); centavos inteiros e `comanda_pagamentos` (vários meios) ficam para a Fase 1 seguinte; hospedagem sem hibernação; Turnstile na reserva pública.
Decisão pendente: comissão do barbeiro em serviço de cliente do clube hoje é 0 (calculada sobre valor líquido).

## Risco do deploy desta etapa
O `Dockerfile` define `NODE_ENV=production`. Com o novo `assertEnv`, o backend **não sobe** no Render se `JWT_PRIVATE_KEY` tiver menos de 32 caracteres (ou for `secret`/`supersecret`/`changeme`) ou se `FRONTEND_URL` não estiver definida. Conferir as variáveis no Render **antes** do push; trocar o JWT invalida as sessões abertas.

## Próximas etapas
- [ ] Corrigir pendências 1–4 acima (cada uma com teste)
- [ ] `tests` de isolamento por tenant nos services (mock do Supabase ou banco de teste)
- [ ] MFA para o admin da plataforma
- [ ] `/api/health` com checagem de banco; logger sem dado pessoal
- [ ] E-mail (Resend) + fila de lembretes; WhatsApp real atrás de interface
- [ ] LGPD: termos, privacidade, consentimento, descadastro, foto com consentimento
- [ ] `dev-demo` com dados fictícios; landing honesta; oferta Fundador e scripts (ver `planejamento-venda-urgente.md` do AgilizaMed)
- [ ] Runbooks: deploy, backup/restauração, incidentes, rotação de chaves
- [ ] Comissão e pagamento insert-only; centavos inteiros

## Dívidas conhecidas
Stripe sem chaves; WhatsApp mock; sem e-mail; Render free hiberna; upload de foto uma por vez; schema aplicado à mão.
