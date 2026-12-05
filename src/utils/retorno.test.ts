import { describe, expect, it } from 'vitest';
import { diaLocal, passouDoCiclo } from './retorno';
import { paraCentavos } from './money';

const agora = new Date('2026-12-04T12:00:00-03:00');
const r = (ultimo: string, cicloDias: number | null) => ({ clienteId: 'x', atendimentos: 2, ultimo, cicloDias });

describe('retorno de clientes', () => {
  it('usa o ciclo do próprio cliente, com folga de pelo menos 7 dias', () => {
    expect(passouDoCiclo(r('2026-11-07', 21), agora)).toBe(false); // 27 dias, limite 28
    expect(passouDoCiclo(r('2026-11-05', 21), agora)).toBe(true); // 29 dias
  });
  it('sem ciclo, só depois de 60 dias; sem visitas, nunca', () => {
    expect(passouDoCiclo(r('2026-10-10', null), agora)).toBe(false);
    expect(passouDoCiclo(r('2026-09-01', null), agora)).toBe(true);
    expect(passouDoCiclo(undefined, agora)).toBe(false);
  });
  it('dia local não vira por causa do UTC', () => {
    expect(diaLocal(new Date(2026, 11, 4, 23, 30))).toBe('2026-12-04');
  });
});

describe('dinheiro digitado', () => {
  it('converte para centavos inteiros e recusa lixo', () => {
    expect(paraCentavos('R$ 1.234,56')).toBe(123456);
    expect(paraCentavos('10')).toBe(1000);
    expect(paraCentavos('0,1')).toBe(10);
    for (const ruim of ['', '-1', 'abc', '1,234', '1e3']) expect(paraCentavos(ruim)).toBeNull();
  });
});
