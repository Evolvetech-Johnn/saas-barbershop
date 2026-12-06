# Migrations

Regra: `supabase-schema.sql` (raiz) é o schema consolidado e reflete produção. Toda mudança nova entra **nos dois lugares**:
1. edite `supabase-schema.sql`;
2. crie aqui um arquivo numerado com só o SQL da mudança, idempotente (`if not exists`, `drop ... if exists` antes de `create policy/constraint`).

Nunca edite uma migration já aplicada. Nada destrutivo (`drop table/column`) sem aprovação explícita.
Aplicação em produção é manual no SQL Editor do Supabase (`/sync-schema`). Marque abaixo quando aplicar.

| Arquivo | Descrição | Aplicada em produção |
|---|---|---|
| `0001_baseline.sql` | (marcador) schema consolidado até o commit 3a768a8, inclui plano Franquia | sim |
| `0002_comanda_atomica_estoque.sql` | RPCs fechar/estornar comanda e estoque, imutabilidade, anti-sobreposição | sim (2026-12-06) |
| `0003_lembretes_privacidade_limites_caixa.sql` | aceite no agendamento, fila de lembretes, descadastro, limites do plano, retorno de clientes, caixa | sim (2026-12-06) |
| `0004_financeiro_sem_delete.sql` | trava de DELETE em comandas, itens, comissões, caixas e movimentos | sim (2026-12-06) |
| `0005_comanda_pagamentos.sql` | pagamento dividido (`comanda_pagamentos`, insert-only), centavos na comanda, nova assinatura de `fechar_comanda`, `resumo_caixa` por pagamentos | sim (2026-12-06) — publicar o backend novo junto |
| `0006_purga_notificacoes.sql` | `purgar_notificacoes(dias)`: apaga notificações encerradas de agendamentos passados há mais de 90 dias | sim (2026-12-06) |
