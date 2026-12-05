# Backup e restauração

> Ainda **não testado** neste projeto. Um backup só conta depois de restaurado uma vez.

## Backup
- Confira no painel do Supabase o que o plano atual inclui (no gratuito não há backup automático para restaurar).
- Cópia manual, antes de cada migration e ao menos semanal:

  ```bash
  pg_dump "$DATABASE_URL" --format=custom --no-owner --file=backup-AAAA-MM-DD.dump
  ```
  A string de conexão é segredo: use variável de ambiente, nunca arquivo do repositório.
- O dump contém dados pessoais: guarde cifrado, com acesso restrito e prazo de descarte. Nunca no Git.

## Ensaio de restauração (mensal)
1. Crie um projeto Supabase separado, só para o ensaio.
2. `pg_restore --no-owner --dbname="$URL_DO_ENSAIO" backup.dump`
3. Compare contagens de `tenants`, `agendamentos`, `comandas`.
4. Anote data, duração e problemas aqui. Apague o projeto de ensaio.

## Registro
| Data | Resultado | Tempo para restaurar |
|---|---|---|
| — | nunca ensaiado | — |
