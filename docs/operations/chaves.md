# Troca de chaves

Trocar quando houver suspeita de exposição, saída de alguém com acesso, e ao menos uma vez por ano.
Nunca cole valores em chat, issue, commit ou log.

| Chave | Onde | Efeito da troca |
|---|---|---|
| `SUPABASE_KEY` (service_role) | Supabase → Render | acesso total ao banco; atualizar o Render logo em seguida |
| `JWT_PRIVATE_KEY` | Render | todos precisam entrar de novo; sem `LINK_SECRET`, os links de e-mail já enviados deixam de funcionar |
| `LINK_SECRET` | Render | invalida links de reserva e descadastro já enviados |
| `RESEND_API_KEY` | Resend → Render | fila continua e tenta de novo |
| `CRON_SECRET` | Render **e** GitHub Secrets | atualizar os dois |
| Stripe / Cloudinary | painel → Render | conferir webhook e upload |

## Pendência imediata
A senha do administrador da plataforma que já esteve em documento do repositório continua válida em produção até ser trocada. Trocar agora, e não reutilizar a senha de demonstração do `seed.ts` fora do ambiente local.
