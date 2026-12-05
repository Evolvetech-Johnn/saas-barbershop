import { apiRequest } from '@/config/api';

export interface ReservaPublica {
  barbearia: string;
  slug: string;
  telefone?: string;
  servico: string;
  profissional: string;
  dataHora: string;
  status: 'confirmado' | 'concluido' | 'faltou' | 'cancelado';
  podeCancelar: boolean;
}

const post = <T>(url: string, token: string) => apiRequest<T>(url, { method: 'POST', body: JSON.stringify({ token }) });

export const publicoService = {
  consultarReserva: (token: string) => post<ReservaPublica>('/publico/reserva/consultar', token),
  cancelarReserva: (token: string) => post<{ success: boolean }>('/publico/reserva/cancelar', token),
  descadastrar: (token: string) => post<{ success: boolean }>('/publico/descadastro', token),
};
