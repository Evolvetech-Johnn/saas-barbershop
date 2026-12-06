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

## Etapa 3 — melhorias trazidas do Medicare (2026-12-04) — código pronto, **sem commit, sem deploy, migrations 0002 e 0003 não aplicadas**
- [x] Lembretes por e-mail (Resend): fila no banco, confirmação/24h/2h/cancelamento, link assinado para ver e cancelar, descadastro; agendador em `.github/workflows/lembretes.yml`. Só para reserva com aceite do aviso.
- [x] LGPD: aceite versionado na reserva pública; páginas de privacidade e termos (**minutas**, com pendências marcadas).
- [x] Limites de plano no banco; caixa do dia (centavos, imutável após fechar); clientes "para chamar de volta" (dono e recepção; dados reais no lugar dos fixos).
- [x] Visual e uso: vitrine do produto, 404, diálogo de confirmação, primeiros passos, uso do plano, mensagens de erro do servidor; cores `base-*`, `support-*` e `border-subtle/strong` restauradas no Tailwind (as bordas saíam brancas).
- [x] Operação: cabeçalhos no Vercel, Dependabot, `npm audit` no CI, runbooks em `docs/operations/`, oferta em `docs/venda/`.
- [x] Dependências: Fastify 5, @fastify/jwt 10, zod 4 (auditoria de produção zerada). Exige Node 20+.
- [x] Auditoria `tenant-isolation`: corrigidos `tenant_id` no corpo movendo registro entre barbearias (crítico), usuário removido renovando acesso, token de renovação valendo como acesso, descadastro após exclusão, e-mail a terceiros pela reserva pública, limite de requisições atrás de proxy.
- [x] Revisão `conformidade-lgpd`: corrigidos configuração obrigatória para enviar e-mail, e-mail em reserva de balcão, acesso do barbeiro ao retorno de todos os clientes.

Verificado: `tsc` (raiz e server), 106 testes backend + 15 frontend, lint (só avisos), build, auditoria de produção, fumaça do servidor sem banco, telas no navegador com API falsa. **Não verificado:** Supabase real, e-mail real, deploy, ações de gravação pela tela contra o backend real, E2E.

### Pendências desta etapa
- Jurídico: textos de privacidade/termos, base legal dos lembretes e formato do checkbox, DPA (Resend, Supabase, hospedagem), prazos de retenção, contrato do SaaS.
- Técnico: ~~purge de `notificacoes`~~ (Etapa 6); expiração do link de reserva; versão do aviso em fonte única; ~~caixa e comandas aceitam `DELETE`~~ (resolvido na Etapa 4); histórico de visitas casa por telefone; access token segue válido até 1 h após remover o usuário; captcha na reserva.
- Antes de qualquer ação de contato a partir de "chamar de volta": consentimento de marketing no cadastro.
- Catálogo `planos_saas` promete recursos que não existem.
- Não feito: trial self-service, cobrança/Stripe, MFA, clube recorrente, WhatsApp, lista de espera, multiunidade, E2E, cofre de credenciais, ambiente demo, fiscal.

## Etapa 4 — trava de DELETE no financeiro (2026-12-06) — código pronto, **sem commit, migration 0004 não aplicada**
- [x] `0004_financeiro_sem_delete.sql` (+ `supabase-schema.sql`): trigger `BEFORE DELETE` em `comandas`, `comanda_itens`, `comissoes`, `caixas` e `caixa_movimentos`. Vale para a `service_role`. Resolve a pendência "caixa e comandas ainda aceitam `DELETE` direto".
- [x] `seed.ts` não apaga mais o financeiro; se já existir, falha com mensagem clara (reset completo de dev = recriar o banco). Decisão do usuário.
- [x] Testes de banco: 1 caso novo em `financeiro.db.test.ts` e asserções em `operacao.db.test.ts`.
Verificado: `tsc` (server) e 107 testes backend. **Não verificado:** frontend nesta etapa (não foi tocado), Supabase de produção. Obs.: `agendamentos` do seed pode falhar por FK se houver comanda ligada; a mensagem do seed já explica.
Aplicar em produção junto com a 0002 e a 0003 (`/sync-schema`), nessa ordem.

## Etapa 5 — pagamento dividido e centavos na comanda (2026-12-06) — código pronto, **sem commit, migration 0005 não aplicada**
- [x] `0005_comanda_pagamentos.sql` (+ espelho no schema): `comanda_pagamentos` (centavos, insert-only, sem DELETE), `comandas.total_centavos`/`desconto_centavos`, `forma_pagamento` aceita `misto`, `resumo_caixa` soma o dinheiro pelos pagamentos (parte em dinheiro de uma venda dividida entra no caixa). Comandas antigas ganham centavos e um pagamento por backfill.
- [x] `fechar_comanda` troca `p_forma` por `p_pagamentos` (jsonb). Regra: no máximo um item sem valor (recebe o restante); sem item sem valor, a soma tem que fechar o total. Tudo na mesma transação (falha não deixa comanda nem baixa de estoque).
- [x] API: `POST /comandas` aceita `formaPagamento` (um meio) **ou** `pagamentos` (até 4). Frontend: "Dividir o pagamento em duas formas" no modal; detalhe da comanda e totais por forma usam os pagamentos.
- [x] 11 testes novos (banco, caixa, schema zod); migration 0005 testada duas vezes seguidas (idempotente).
Verificado: `tsc` (raiz e server), lint (0 erros), build, 117 testes backend + 15 frontend. **Não verificado:** Supabase de produção, a tela no navegador (divisão de pagamento), deploy. Não rodei os agentes `tenant-isolation` (nenhuma rota mudou) nem `conformidade-lgpd` (sem dado pessoal novo).
Atenção no deploy: a 0005 **remove a assinatura antiga** de `fechar_comanda`; o backend antigo deixa de fechar comanda. Aplicar a 0005 e publicar o backend novo juntos.
Ainda aberto de "centavos inteiros": comissão (`comissoes.valor`), itens (`preco_unitario`) e `desconto`/`total` numeric seguem em reais; relatórios leem as colunas numeric. Sem troco para dinheiro (pagamento tem que fechar o total).

## Etapa 6 — purga de notificações (2026-12-06) — código pronto, **sem commit, migration 0006 não aplicada**
- [x] `0006_purga_notificacoes.sql`: `purgar_notificacoes(dias)` (padrão 90, mínimo 30, lote de 1000, só `service_role`). Apaga `enviada`/`falhou`/`ignorada` de agendamentos que passaram há mais de N dias. Não apaga pendente/enviando, agendamento futuro ou recente (evita reenviar confirmação se for reativado) nem `notificacoes_optout` (registro de recusa).
- [x] `POST /notificacoes/processar` chama a purga ao fim de cada rodada; falha na purga só loga e não derruba o envio. A resposta ganha `purgadas`.
- [x] 3 testes de banco (o que apaga e o que fica, optout preservado, prazo mínimo, idempotência).
Verificado: `tsc` (server) e 120 testes backend. **Não verificado:** Supabase de produção, rodada real do agendador. 90 dias é prazo **técnico provisório**: o definitivo é decisão jurídica (já listada nas pendências de retenção). Sem purga ainda: `agendamentos` antigos com e-mail/telefone do cliente (retenção de dado pessoal segue em aberto).

## Migrations 0002–0006 aplicadas em produção (2026-12-06)
Aplicadas por você no SQL Editor do projeto `pxnruoruotkeyqnvlmet`. Conferido por mim só com leituras e chamadas que falham antes de escrever: tabelas (`notificacoes`, `caixas`, `caixa_movimentos`, `comanda_pagamentos`, `movimentacoes_estoque`) e colunas novas existem; `fechar_comanda` nova (jsonb) responde e a antiga (text) não existe mais; `resumo_caixa`, `purgar_notificacoes`, `estornar_comanda` respondem.
**Não conferido:** triggers de imutabilidade/DELETE (só testáveis escrevendo), RLS, grants e o backend novo contra o banco real. **O backend de produção (Render) ainda é o antigo e NÃO fecha comanda até o deploy novo** (assinatura antiga removida). Publicar o backend logo.

## Próximas etapas
- [ ] Corrigir pendências 1–4 acima (cada uma com teste)
- [ ] `tests` de isolamento por tenant nos services (mock do Supabase ou banco de teste)
- [ ] MFA para o admin da plataforma
- [ ] `/api/health` com checagem de banco; logger sem dado pessoal
- [x] E-mail (Resend) + fila de lembretes (código; falta ligar)
- [ ] WhatsApp real atrás de interface
- [ ] LGPD: revisão jurídica das minutas; foto com consentimento
- [ ] `dev-demo` com dados fictícios
- [x] Landing, oferta Fundador e scripts
- [x] Runbooks (restauração ainda não ensaiada)
- [~] Comissão e pagamento insert-only; centavos inteiros (pagamento e total da comanda feitos na Etapa 5; falta comissão e itens)

## Dívidas conhecidas
Stripe sem chaves; WhatsApp mock; e-mail não ligado; Render free hiberna; upload de foto uma por vez; schema aplicado à mão.
