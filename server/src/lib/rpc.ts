import { AppError } from './httpError';

const PREFIXO = 'APP:';

/**
 * Converte o erro de uma função RPC/insert do Postgres em AppError quando é um erro de negócio
 * (`raise exception 'APP:...'`, conflito de horário, duplicidade). Qualquer outro erro vira Error
 * comum: a rota loga e responde genérico, sem vazar a mensagem do banco.
 */
export function rpcError(error: { message?: string; code?: string } | null | undefined): Error {
  const msg = error?.message ?? '';
  if (msg.startsWith(PREFIXO)) return new AppError(msg.slice(PREFIXO.length).trim(), 422);
  if (error?.code === '23P01') return new AppError('Horário conflitante para este profissional.', 409);
  if (error?.code === '23505') return new AppError('Registro duplicado.', 409);
  return new Error(msg || 'erro de banco');
}
