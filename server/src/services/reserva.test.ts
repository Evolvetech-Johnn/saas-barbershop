import { podeCancelar } from './reservaService';

describe('cancelamento pelo link', () => {
  const agora = Date.parse('2026-12-10T12:00:00Z');
  it('vale até 2 horas antes e só para reserva confirmada', () => {
    expect(podeCancelar('confirmado', '2026-12-10T14:00:00Z', agora)).toBe(true);
    expect(podeCancelar('confirmado', '2026-12-10T13:59:00Z', agora)).toBe(false);
    expect(podeCancelar('concluido', '2026-12-11T14:00:00Z', agora)).toBe(false);
    expect(podeCancelar('cancelado', '2026-12-11T14:00:00Z', agora)).toBe(false);
  });
});
