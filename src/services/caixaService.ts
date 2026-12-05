import { apiRequest } from '@/config/api';

export interface Caixa {
  id: string;
  abertoEm: string;
  aberturaCentavos: number;
  fechadoEm: string | null;
  esperadoCentavos: number | null;
  contadoCentavos: number | null;
  diferencaCentavos: number | null;
  observacao: string | null;
}
export interface ResumoCaixa {
  aberturaCentavos: number;
  vendasDinheiroCentavos: number;
  estornosDinheiroCentavos: number;
  suprimentosCentavos: number;
  sangriasCentavos: number;
  despesasCentavos: number;
  esperadoCentavos: number;
  porForma: Record<string, number>;
}
export type TipoMovimento = 'suprimento' | 'sangria' | 'despesa';
export interface Movimento {
  id: string;
  tipo: TipoMovimento;
  valorCentavos: number;
  descricao: string;
  createdAt: string;
}
export type CaixaAtual = { caixa: null } | { caixa: Caixa; resumo: ResumoCaixa; movimentos: Movimento[] };

const post = (url: string, body: unknown) => apiRequest<CaixaAtual>(url, { method: 'POST', body: JSON.stringify(body) });

export const caixaService = {
  atual: () => apiRequest<CaixaAtual>('/caixa/atual'),
  historico: () => apiRequest<Caixa[]>('/caixa/historico'),
  abrir: (aberturaCentavos: number) => post('/caixa/abrir', { aberturaCentavos }),
  lancar: (tipo: TipoMovimento, valorCentavos: number, descricao: string) => post('/caixa/movimentos', { tipo, valorCentavos, descricao }),
  fechar: (contadoCentavos: number, observacao?: string) => post('/caixa/fechar', { contadoCentavos, observacao }),
};
