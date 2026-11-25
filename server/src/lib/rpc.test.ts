import { rpcError } from './rpc';
import { AppError } from './httpError';

describe('rpcError', () => {
  it('erro de negócio do banco (APP:) vira AppError 422 com a mensagem', () => {
    const e = rpcError({ message: 'APP:Estoque insuficiente de "Pomada".' });
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(422);
    expect(e.message).toBe('Estoque insuficiente de "Pomada".');
  });
  it('sobreposição de horário (23P01) vira 409', () => {
    const e = rpcError({ message: 'conflicting key value violates exclusion constraint', code: '23P01' }) as AppError;
    expect(e.status).toBe(409);
    expect(e.message).not.toContain('constraint');
  });
  it('qualquer outro erro continua genérico (não vira AppError)', () => {
    expect(rpcError({ message: 'relation "x" does not exist', code: '42P01' })).not.toBeInstanceOf(AppError);
  });
});
