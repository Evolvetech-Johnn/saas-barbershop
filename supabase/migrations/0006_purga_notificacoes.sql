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
