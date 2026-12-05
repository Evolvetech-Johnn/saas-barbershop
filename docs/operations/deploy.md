# Deploy

Frontend no Vercel, backend no Render, banco no Supabase.

## Antes
- `npm run lint && npx tsc --noEmit && npm test && npm run build` na raiz.
- `npx tsc --noEmit && npm test` em `server/`.

## Ordem (importa)
1. **Backup** do banco (ver `backup-restore.md`).
2. Se a `0002` ainda não foi aplicada, confira agendamentos sobrepostos antes: ela cria uma restrição que falha se existirem.

   ```sql
   select a.id, b.id from agendamentos a join agendamentos b
     on a.tenant_id = b.tenant_id and a.profissional_id = b.profissional_id and a.id < b.id
    and a.deleted_at is null and b.deleted_at is null
    and a.status in ('confirmado','concluido') and b.status in ('confirmado','concluido')
    and a.data_hora < b.data_hora + b.duracao_minutos * interval '1 minute'
    and b.data_hora < a.data_hora + a.duracao_minutos * interval '1 minute';
   ```
   Resolva o que aparecer antes de continuar.
3. Aplique no SQL Editor, na ordem: `0002_*.sql`, depois `0003_*.sql`. Marque em `supabase/migrations/README.md`.
4. Publique **backend e frontend juntos**: o agendamento público novo exige o aceite de privacidade, que o frontend antigo não envia.
5. Quem estava logado precisará entrar de novo quando o acesso expirar (o token de renovação mudou de formato).
6. Confira o IP real nos limites de requisição: o backend confia em 1 proxy (`TRUST_PROXY_HOPS`). Se várias pessoas tomarem "Muitas requisições" juntas, o número está errado.
7. Confira `GET /api/health` (`status: ok`), faça um login, um agendamento público de teste e cancele.

## Variáveis
Backend (Render): `SUPABASE_URL`, `SUPABASE_KEY`, `JWT_PRIVATE_KEY` (32+ aleatórios), `FRONTEND_URL`, `NODE_ENV=production`, Node 20 ou superior.
Opcionais: Stripe, Cloudinary, e as de e-mail (ver `lembretes.md`).

Frontend (Vercel): `VITE_API_URL`; opcionais `VITE_EMAIL_ATIVO=yes` (só depois de um e-mail real ter chegado) e `VITE_CONTATO_WHATSAPP` (só dígitos, com 55). Variáveis `VITE_*` valem no build: mudou, faça redeploy.

## Voltar atrás
Vercel e Render permitem republicar a versão anterior. As migrations 0002/0003 não apagam dados e não são revertidas; o frontend antigo, porém, não consegue agendar contra o backend novo (aceite obrigatório), então reverta os dois.

## Limitação conhecida
O Render gratuito hiberna: a primeira requisição pode levar perto de um minuto. Antes de vender, usar plano sem hibernação.
