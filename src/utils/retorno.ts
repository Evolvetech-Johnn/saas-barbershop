export interface ResumoCliente {
  clienteId: string;
  atendimentos: number;
  ultimo: string; // AAAA-MM-DD
  cicloDias: number | null;
}

const SEM_CICLO_DIAS = 60;
const FOLGA_MINIMA_DIAS = 7;

export const diasDesde = (diaISO: string, agora = new Date()) =>
  Math.floor((agora.getTime() - new Date(`${diaISO}T12:00:00-03:00`).getTime()) / 86400000);

/** Passou do próprio ciclo de retorno (com folga) ou, sem histórico para ter ciclo, sumiu há 60+ dias. */
export function passouDoCiclo(r: ResumoCliente | undefined, agora = new Date()): boolean {
  if (!r) return false;
  const limite = r.cicloDias ? r.cicloDias + Math.max(FOLGA_MINIMA_DIAS, r.cicloDias * 0.25) : SEM_CICLO_DIAS;
  return diasDesde(r.ultimo, agora) > limite;
}

export const formatarDia = (diaISO: string) => diaISO.split('-').reverse().join('/');

/** Data local AAAA-MM-DD (toISOString usaria UTC e viraria o dia à noite no Brasil). */
export const diaLocal = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
