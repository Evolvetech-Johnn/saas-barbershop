-- 0004: dinheiro é insert-only também contra DELETE.
-- Até a 0003 só o UPDATE era bloqueado nestas tabelas. Correção é novo lançamento (estorno), não apagar.
-- Vale inclusive para a service_role. Não há rota que apague estas tabelas.
-- Idempotente. Não destrutivo (só adiciona triggers).

create or replace function trg_financeiro_sem_delete() returns trigger language plpgsql as $$
begin
  raise exception 'Registro financeiro não pode ser apagado: lance um estorno ou um novo lançamento.';
end $$;

drop trigger if exists comandas_sem_delete on comandas;
create trigger comandas_sem_delete before delete on comandas for each row execute function trg_financeiro_sem_delete();
drop trigger if exists comanda_itens_sem_delete on comanda_itens;
create trigger comanda_itens_sem_delete before delete on comanda_itens for each row execute function trg_financeiro_sem_delete();
drop trigger if exists comissoes_sem_delete on comissoes;
create trigger comissoes_sem_delete before delete on comissoes for each row execute function trg_financeiro_sem_delete();
drop trigger if exists caixas_sem_delete on caixas;
create trigger caixas_sem_delete before delete on caixas for each row execute function trg_financeiro_sem_delete();
drop trigger if exists caixa_movimentos_sem_delete on caixa_movimentos;
create trigger caixa_movimentos_sem_delete before delete on caixa_movimentos for each row execute function trg_financeiro_sem_delete();
