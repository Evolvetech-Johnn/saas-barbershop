# Incidentes

## Primeiro minuto
1. `GET /api/health`: `db: down` aponta para o Supabase; sem resposta, para o Render (ou hibernação).
2. Logs no Render. Eles não trazem corpo, cabeçalhos nem tokens de link; mantenha assim.
3. Algo mudou? Último deploy ou migration. Na dúvida, republique a versão anterior (ver `deploy.md`).

## Suspeita de vazamento ou acesso indevido
1. Conter: trocar chaves (`chaves.md`), desativar o acesso envolvido.
2. Preservar logs e anotar horários, sem apagar nada.
3. Delimitar: quais barbearias (`tenant_id`), quais dados, que período.
4. Avisar quem decide. A obrigação de comunicar a ANPD e os titulares tem prazo curto: envolver jurídico/DPO no mesmo dia.
5. Corrigir, cobrir com teste e registrar a causa aqui.

## Sintomas comuns
| Sintoma | Verificar |
|---|---|
| Primeiro acesso muito lento | hibernação do Render gratuito |
| Agendamento público recusado após deploy | frontend e backend em versões diferentes; migration 0003 aplicada? |
| E-mails não saem | `lembretes.md` |
| Erro de CORS | `FRONTEND_URL` igual à origem do site, sem barra no final |
| "Limite de ... do plano" | uso em Assinatura; é a regra do plano |
