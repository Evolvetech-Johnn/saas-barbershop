# Plano: deixar o Barbearia SaaS pronto para venda (nível profissional)

Data: 2026-11-25. Base: leitura do código atual (schema, rotas, services, páginas), `PROGRESS.md`, `HANDOFF.md` e os docs do AgilizaMed/Medicare (`blueprint-barbearias.md`, `planejamento-venda-urgente.md`, `roadmap.md`).

**Limites desta análise:** li o código e os docs; **não rodei** testes, build nem o app em produção. Não consultei concorrentes nem validei preços. Não é parecer jurídico, fiscal ou contábil.

---

## 1. Veredito

O produto tem uma boa espinha dorsal (multi-tenant, agenda pública com disponibilidade real, comanda, comissão, estoque, fidelidade, superadmin, CI e testes-guarda de arquitetura). Mas **hoje não pode ser cobrado de uma barbearia real**, por três grupos de motivos:

1. **O núcleo financeiro tem erros de regra** (a parte que o dono mais confere).
2. **Faltam as funções que fazem uma barbearia pagar mensalidade**: lembrete/anti no-show, caixa, clube funcionando, retorno de clientes.
3. **Faltam as bases de operar um SaaS**: trial/cobrança, limites de plano, e-mail, LGPD, backup, monitoramento.

A comparação com o AgilizaMed mostra o mesmo padrão: lá o código era forte e o que travava a venda era operação e proposta comercial. Aqui, além disso, há bugs de dinheiro.

---

## 2. Comparação com o AgilizaMed (o que o blueprint exige × o que existe)

| Capacidade (blueprint) | AgilizaMed | Barbearia hoje | Lacuna |
|---|---|---|---|
| Isolamento multi-tenant | RLS + `has_permission` + testes PGlite | Filtro `tenant_id` no código (service_role) + RLS como rede + testes-guarda de rota | **Sem teste de isolamento nos services** (pendência declarada). Um `where` esquecido vaza |
| Papéis/permissões | Granulares no banco, barbeiro vê só o seu | 4 papéis fixos (`admin`, `profissional`, `recepcao`, `cliente`) | Sem permissão fina (ex.: recepção dar desconto, ver financeiro). Falta papel `gerente` |
| Agenda | Exclusion constraint por profissional e sala | Índice único `(tenant, profissional, data_hora)` | **Só impede o mesmo início**: 10:00-10:30 e 10:15 passam. Há `timeOverlap.ts` no app, mas sem garantia no banco e com corrida possível |
| Agendamento online | `/agendar/[slug]` | Existe, com disponibilidade real | Sem confirmação/sinal, sem validar se o tenant existe/está ativo (pendência 5) |
| Fila / lista de espera | `process_waitlist` | Não existe | Falta |
| Comanda/PDV | Controle de desconto, vários meios | Comanda com 1 forma de pagamento | **Bugs críticos** (seção 3) |
| Comissão por regra | `payout rule`, insert-only | **50% fixo no código**; ignora `servicos.comissao_percentual` | Crítico |
| Caixa / financeiro | Fechamento de caixa, contas a pagar, estornos | Só fluxo de caixa derivado das comandas | Sem abertura/fechamento, sem despesas, sem estorno |
| Clube de assinatura | Cobrança recorrente + ledger de créditos | Tabelas `planos_fidelidade`/`assinaturas_fidelidade` sem cobrança nem consumo de créditos | É só cadastro |
| Estoque | Movimentações insert-only | Campo `quantidade` no produto | **Venda de produto não baixa estoque** |
| Notificações | Fila + agendador + e-mail | Nada (WhatsApp é mock em localStorage) | Principal alavanca comercial ausente |
| Cofre de credenciais por tenant | `0024_credentials` | Não existe | Necessário para WhatsApp/gateway por barbearia |
| LGPD (termos, consentimento, descadastro) | Existe | Não existe | Bloqueia dado real |
| Planos/trial/limites | Trial, limites por trigger, Stripe com adaptador | Planos existem; **limites não são aplicados**; sem trial; Stripe sem chave | Falta |
| MFA do admin da plataforma | Sim | Não (pendência) | Falta |
| Onboarding por checklist | Sim | `OnboardingPage` (seletor de barbearias, resquício de mock) | Refazer |
| Ambiente demo com dados fictícios | `dev-demo/` | Só `seed` | Falta |
| Runbooks (deploy, backup, incidentes, chaves) | 5 documentos | Nenhum | Falta |
| E2E / acessibilidade / carga | Playwright, axe | Só unitários (~53 testes) | Falta |
| Observabilidade | — | Sem health real, sem erro/alerta | Falta |

---

## 3. Achados do código (ordenados por gravidade)

Cada item tem origem no código lido; severidade pensando em "dono de barbearia confere e perde a confiança".

### Críticos (dinheiro e dado)

| # | Achado | Onde | Efeito |
|---|---|---|---|
| C1 | **Comissão fixa em 50%** e calculada sobre `total` (já com desconto, incluindo produtos). Ignora `servicos.comissao_percentual` | `comandaService.create` | Repasse errado para todo barbeiro com regra diferente de 50% |
| C2 | **`total` e `desconto` vêm do cliente** sem recalcular a partir dos itens; itens com `precoUnitario` livre; `POST /comandas` repassa o body inteiro (`...request.body`) | `routes/comandas.ts`, `comandaService.create` | Qualquer usuário (inclusive papel `cliente`/`recepcao`) lança total arbitrário. Preço e profissional/cliente/serviço de outro tenant não são validados (`profissional_id`, `cliente_id`, `item_id` sem checar `tenant_id`) |
| C3 | **Criação da comanda não é atômica** (comanda → itens → comissão → agendamento). Falha no meio deixa comanda sem itens ou sem comissão (o próprio código admite) | `comandaService.create` | Faturamento e comissão inconsistentes |
| C4 | **`PUT /comandas/:id` edita total/desconto livremente; `DELETE /comissoes` existe no service; `PATCH` marca comissão paga sem trilha** | `comandas.ts`, `comissaoService` | Contraria a regra "pagamento e comissão são insert-only"; fraude interna sem rastro |
| C5 | **Estoque não é baixado na venda** e não há `movimentacoes_estoque` | `comandaService` | Estoque sempre errado; "alerta de estoque mínimo" inútil |
| C6 | **Dinheiro em `numeric` com ponto flutuante no JS** (`total * 0.5`), não em centavos inteiros | schema e services | Arredondamento divergente; viola a regra do projeto para tabelas novas e precisa de migração controlada para as antigas |
| C7 | **Sem autorização por papel**: fora de `usuarios` e `superadmin`, nenhuma rota usa `requireAdmin` (conferido por grep); todas aceitam qualquer papel logado | `routes/*` | Barbeiro ou recepção lê comissão e faturamento de todos e lança/edita comandas |
| C8 | **Agendamento público sem checagem** de tenant ativo, de serviço/profissional pertencerem ao tenant, antecedência mínima, limite por telefone e CAPTCHA | `routes/agendamentos.ts` (POST público) | Spam de reservas, agenda poluída, reserva em tenant suspenso |
| C9 | **Conflito de horário só por início exato** (ver tabela da seção 2) | `agendamentos_slot_unico` | Dois clientes sobrepostos na mesma cadeira |

### Altos (segurança e operação)

| # | Achado |
|---|---|
| A1 | `admin123` do superadmin ativo em produção e escrito no `HANDOFF.md` (pendência 3). **Trocar já**, rotacionar `JWT_PRIVATE_KEY` junto |
| A2 | Sem revogação de sessão; JWT 1 h/7 d; sem MFA do admin da plataforma |
| A3 | **Limites de plano não aplicados** (`limite_profissionais` etc. só existem no catálogo): cliente Start usa tudo |
| A4 | Sem trial, sem bloqueio por inadimplência; `tenants.status` não gera efeito claro no app |
| A5 | Relatórios fazem 1+ consulta por mês em loop, sem fuso `America/Sao_Paulo` (usa `new Date()` do servidor): faturamento do "mês" desvia na virada. `relatorios` filtra agendamentos por `created_at`, não por `data_hora` |
| A6 | Render free hiberna (30-50 s na primeira visita): a vitrine pública de uma barbearia não pode demorar isso |
| A7 | Schema aplicado à mão; `supabase/migrations` só tem baseline |
| A8 | Rate limit 100/min global por IP; sem proteção específica de login por conta |
| A9 | Upload só de imagem única; sem validar tipo pelos bytes nem tamanho por plano |
| A10 | Cadastro de cliente: telefone sem normalização/validação (E.164) → duplicados e WhatsApp futuro quebrado |

### Médios (produto)

- `ClientesPage` mostra **"12 atendimentos" e "25/06/2026" fixos** (mock). Não pode ir para demo.
- `OnboardingPage` ainda lista todas as barbearias (resquício do mock): não é um onboarding de dono.
- WhatsApp: UI sobre localStorage. Está escondida; manter assim até existir integração real.
- Sem página de Termos/Privacidade, sem `/descadastrar`, sem consentimento no agendamento público.
- Sem recuperação de senha (depende de e-mail).
- Sem logs de auditoria (quem alterou preço, desconto, comissão, estornou).
- Cobertura de testes: só funções puras e guardas de rota; **nenhum teste de regra de negócio** (comissão, comanda, disponibilidade) e nenhum E2E.

---

## 4. Plano de execução

Ordem pensada para **poder vender o quanto antes sem prometer o que não existe** e sem corromper dinheiro. Estimativas assumem 1 desenvolvedor em tempo integral; são ordens de grandeza, não compromisso.

### Fase 0 — Segurança e higiene (3-4 dias) — pré-requisito de qualquer cliente
- [ ] Trocar a senha do superadmin; remover do `HANDOFF.md`; rotacionar `JWT_PRIVATE_KEY` (invalida sessões; avisar).
- [ ] Conferir env do Render antes do push (risco já documentado no `PROGRESS.md`) e subir as correções 1, 2 e 4 que estão só no código.
- [ ] Autorização por papel em todas as rotas: matriz `papel × rota` (barbeiro: só a própria agenda e a própria comissão; recepção: sem financeiro/relatórios/equipe; cliente: nada interno). Teste-guarda que falha se rota nova não declara papel.
- [ ] Agendamento público: validar tenant ativo, serviço/profissional do tenant, janela mínima/máxima, normalizar telefone, limite por telefone/IP, honeypot ou Turnstile.
- [ ] Teste de isolamento nos services (A × B para cada tabela) com Postgres de teste (PGlite ou Supabase local), como o AgilizaMed fez.
- [ ] Constraint de não sobreposição: `btree_gist` + `exclusion constraint (tenant, profissional, tstzrange(data_hora, data_hora + duracao))` onde `status <> 'cancelado'`. Migration numerada.
- [ ] Hospedagem sem hibernação (Render pago ou Fly/Railway) e `/api/health` com checagem de banco.

### Fase 1 — Núcleo financeiro correto (1-2 semanas) — o que o dono confere todo dia
Decisão de modelagem: criar tabelas novas em **centavos inteiros** e insert-only, migrando o histórico por script.
- [ ] RPC Postgres `fechar_comanda(...)` **transacional**: valida itens contra o catálogo do tenant, **recalcula** total no servidor, aplica limite de desconto por papel, baixa estoque, gera comissão e conclui o agendamento, tudo ou nada.
- [ ] `comanda_pagamentos` (insert-only, vários meios por comanda: Pix + cartão + dinheiro + crédito do clube) e `estornos` como novo lançamento.
- [ ] Comanda imutável após fechada: sem `PUT` de valores; correção = estorno + nova comanda. Remover `DELETE /comissoes`.
- [ ] Regras de comissão: `regras_comissao` (barbeiro × serviço/produto/categoria, percentual, vigência). Calcular sobre o valor líquido do item, não da comanda. `comissoes` insert-only; pagamento via `repasses` (fechamento quinzenal/mensal com comprovante) em vez de `UPDATE status`.
- [ ] `movimentacoes_estoque` insert-only (entrada, venda, uso na cadeira, ajuste com motivo); saldo derivado; estoque mínimo; custo → margem de produto.
- [ ] Caixa: abertura/fechamento por dia e operador, sangria/suprimento, conferência por meio de pagamento, despesas (contas a pagar simples).
- [ ] Auditoria (`audit_logs`, só metadados) de preço, desconto, estorno, repasse, mudança de papel.
- [ ] Testes de regra: comissão (arredondamento, desconto, produto × serviço), fechamento atômico, estoque, estorno, concorrência de reserva.

### Fase 2 — O que faz a barbearia pagar a mensalidade (2-3 semanas)
- [ ] **E-mail transacional (Resend)**: confirmação, lembrete, recuperação de senha, convite de equipe. Fila `notificacoes` com tentativa/retry e agendador (cron do Supabase ou worker).
- [ ] **WhatsApp real atrás de uma interface** (`getWhatsAppProvider()` retorna `null` até haver chave; credencial por tenant em cofre criptografado). Começar por provedor oficial (Meta Cloud API) ou parceiro; **não anunciar até funcionar de ponta a ponta**.
- [ ] **Anti no-show**: lembrete 24 h/2 h com link de confirmar/cancelar, política de cancelamento, sinal Pix opcional, **lista de espera** que preenche cancelamentos.
- [ ] Agenda de nível profissional: bloqueios, folgas, intervalo de almoço, feriados, escala por barbeiro, duração por serviço × barbeiro, cadeiras como recurso, visão semanal e por profissional, remarcar por arrastar, encaixe com permissão.
- [ ] Reserva pública: escolher "qualquer profissional", reserva de vários serviços, página por barbeiro, SEO/OG do mini-site (`/b/:slug`), domínio próprio opcional, QR code e link para bio do Instagram.
- [ ] **Retorno de clientes**: ciclo médio por cliente, lista de "passaram do ciclo", mensagem de reativação (com opt-in), aniversariantes.
- [ ] **Clube de assinatura funcionando**: plano com N cortes/mês, cobrança recorrente do cliente final (Pix recorrente/cartão via Stripe ou Asaas/Mercado Pago atrás de interface), `creditos_clube` insert-only, consumo na comanda, pausa/cancelamento, inadimplência. Passa pelo agente `conformidade-lgpd` e por revisão de cobrança recorrente.
- [ ] Ficha do cliente real: histórico, preferências, último serviço, ciclo, gasto total, observações; remover os mocks da `ClientesPage`.
- [ ] Fidelidade/indicação (pontos e código), só depois do clube.

### Fase 3 — Operar como SaaS (2 semanas)
- [ ] **Assinatura do SaaS**: trial de 14 dias com cadastro autônomo (`/comecar`), checkout Stripe (ou Asaas/Pix para o público brasileiro), webhook idempotente, bloqueio gradual por inadimplência (aviso → somente leitura → suspenso), portal de cobrança. Stripe só vira "ativo" na landing depois de testado ao vivo.
- [ ] **Limites e recursos por plano aplicados no backend** (profissionais, serviços, clientes, fotos, módulos: estoque no Pro, clube/BI no Premium, multi-unidade na Franquia) com mensagem clara de upgrade.
- [ ] **Onboarding do dono por checklist** (nome e slug, logo, serviços, barbeiros, horários, primeira reserva de teste, link público), em vez do seletor de barbearias.
- [ ] **Multi-unidade** para o plano Franquia (`unidades` + `unidade_id` nas tabelas operacionais, relatório consolidado, papel `gerente`). Se não for entregue, **tirar "multi-filial" do plano Franquia**.
- [ ] Superadmin: MFA obrigatório, impersonação auditada (somente leitura), métricas reais de MRR/churn/uso, status de saúde por tenant.
- [ ] Importação de clientes e catálogo por planilha (CSV) e exportação dos dados do próprio tenant.
- [ ] Painel do dono: ocupação por cadeira, ticket médio, receita por barbeiro, retorno, no-show, LTV, ranking de serviços, meta mensal; consultas agregadas no banco (views/RPC), fuso `America/Sao_Paulo`.

### Fase 4 — Confiança e conformidade (1-2 semanas, em paralelo à Fase 3)
- [ ] Termos de uso e Política de Privacidade (revisão jurídica), aceite registrado, DPA/contrato operador-controlador com a barbearia, `/descadastrar` de um clique, consentimento específico para marketing e para fotos, exportação/eliminação a pedido, retenção definida. Rodar `conformidade-lgpd` antes de fechar.
- [ ] Logger sem dado pessoal; Sentry (ou equivalente) com scrub; alertas de erro 5xx e de falha de e-mail/webhook.
- [ ] Backup: Supabase Pro (PITR) e **restauração testada**; runbooks (deploy, backup/restauração, incidente, rotação de chaves, agendador).
- [ ] E2E (Playwright) dos fluxos: cadastro do tenant → configuração → reserva pública → comanda → comissão → fechamento de caixa; teste de **permissão negada** por papel; acessibilidade (axe) nas páginas públicas; teste de carga simples na reserva.
- [ ] Segurança: dependências (Dependabot + `npm audit` no CI), CSP no Vercel, revogação de refresh token, lockout por conta, política de senha.
- [ ] Fiscal: **decidir e comunicar**. Nesta fase o produto **não emite nota fiscal**; deixar isso explícito. Integração com emissor (NFS-e/NFC-e) só depois do primeiro caixa e com contador.

### Fase 5 — Pronto para vender (1 semana)
- [ ] `dev-demo` com **dados 100% fictícios** (`demo-barbearia`) e vídeo de 3-4 minutos: reserva pelo celular, comanda com split de pagamento, comissão do barbeiro, fechamento do caixa, lembrete.
- [ ] Landing honesta (só o que funciona: sem "WhatsApp" nem "nota fiscal" enquanto não existirem), preços, FAQ, termos, depoimento só quando real.
- [ ] Oferta Fundador (modelo do AgilizaMed): implantação assistida + mensalidade com preço travado, 5 vagas; ver `planejamento-venda-urgente.md`. Preço de partida para validar: Start R$ 49,90, Pro R$ 99,90, Premium R$ 199,90, Franquia R$ 349,90 (o catálogo atual) com implantação R$ 297-497. **Valores são hipótese, não validados com o mercado.**
- [ ] Material de venda e scripts para barbearias de Londrina/Cambé (lista de 40: 10 da rede quente + 30 do Google Maps), planilha de funil, contrato de prestação, SLA e canal de suporte.
- [ ] Piloto com 1-2 barbearias reais e acompanhamento semanal; só depois abrir as demais vagas.

---

## 5. Critério de "pronto para vender" (checklist de go-live)

**Bloqueantes (sem isso, não cobrar):**
- [ ] Fases 0 e 1 concluídas, com testes de comissão, fechamento atômico e isolamento passando no CI.
- [ ] Nenhuma tela com dado mockado; nenhuma promessa sem funcionalidade (WhatsApp, nota fiscal, Stripe).
- [ ] Lembrete por e-mail funcionando; recuperação de senha funcionando.
- [ ] Termos, Privacidade, DPA e descadastro publicados e revisados.
- [ ] Backup com restauração testada; hospedagem sem hibernação; monitoramento de erros.
- [ ] Limites de plano aplicados; cobrança (mesmo que manual por Pix) com processo definido.
- [ ] Jornada completa executada em ambiente real por uma barbearia-piloto.

**Fortemente recomendados antes de escalar:** WhatsApp real, clube de assinatura, painel do dono, E2E, multi-unidade (ou retirar do plano), integração fiscal.

---

## 6. Prioridade resumida (se o tempo apertar)

1. Fase 0 inteira (segurança) e **C1–C5 da Fase 1** (comanda, comissão, estoque): sem isso o produto erra dinheiro.
2. E-mail + lembrete + anti no-show (argumento de venda número 1).
3. Trial + limites + cobrança.
4. LGPD/termos.
5. Demo, landing honesta e oferta Fundador, com piloto.
6. O resto (clube, fidelidade, multi-unidade, fiscal, WhatsApp) entra por demanda dos primeiros clientes.

## 7. Decisões que dependem de você

1. **Stack**: manter Fastify + React + Supabase (decidido em 2026-11-25) **e** mover a lógica crítica (fechar comanda, comissão, estoque) para **funções RPC no Postgres**, que dão transação e testes de banco como no AgilizaMed. Recomendo: sim.
2. **Cobrança**: Stripe (cartão, ótimo para assinatura) ou Asaas/Mercado Pago (Pix/boleto, melhor para barbeiro brasileiro)? Recomendo começar com Pix manual no piloto e decidir com 2-3 clientes.
3. **WhatsApp**: Meta Cloud API direta ou parceiro? Muda custo e burocracia.
4. **CNPJ/nota** para faturar a implantação e a mensalidade (falar com contador).
5. **Escopo do plano Franquia**: entregar multi-unidade ou retirar da oferta por enquanto.
6. **Hospedagem**: aceita pagar Render/Fly + Supabase Pro (~US$ 40-60/mês) assim que entrar o primeiro pagamento?
