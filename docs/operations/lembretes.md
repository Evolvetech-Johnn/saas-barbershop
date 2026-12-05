# Lembretes por e-mail

Confirmação, lembrete de 24h, lembrete de 2h e aviso de cancelamento. Só para quem agendou pela página pública (aceitando o aviso de privacidade), informou e-mail e não se descadastrou. Reserva feita no balcão não gera e-mail. Não há WhatsApp.

## Ligar
1. Migration `0003` aplicada.
2. Resend: verificar o domínio remetente (SPF/DKIM).
3. Render: `RESEND_API_KEY`, `NOTIFY_FROM_EMAIL`, `CRON_SECRET` (24+ aleatórios), `API_PUBLIC_URL` (URL do backend, sem `/api`), `FRONTEND_URL`.
4. GitHub → Settings → Secrets → Actions: `API_URL` (terminando em `/api`) e `CRON_SECRET` (o mesmo).
5. Actions → "Lembretes" → Run workflow. Faça um agendamento com um e-mail seu e confira chegada, link de cancelar e descadastro.
6. Só então `VITE_EMAIL_ATIVO=yes` no Vercel e redeploy.

## Limites
- O agendamento do GitHub atrasa às vezes e é desativado em repositório parado. Com clientes pagantes, usar um cron dedicado.
- Cada mensagem tem até 5 tentativas, com espera crescente.

## Diagnóstico
```sql
select tipo, status, count(*) from notificacoes group by 1, 2 order by 1, 2;
```
`401` no workflow: segredos diferentes. `503`: e-mail não configurado no backend. Não cole o conteúdo da fila em chats: há dado pessoal.
