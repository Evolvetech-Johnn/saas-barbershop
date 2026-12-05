import { assinarLink } from './links';
import type { Email } from './email';

export interface Job {
  id: string;
  tenantId: string;
  agendamentoId: string;
  tipo: 'confirmacao' | 'lembrete_24h' | 'lembrete_2h' | 'cancelamento';
  clienteNome: string;
  clienteEmail: string;
  dataHora: string | Date;
  barbearia: string;
  profissional: string;
  servico: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const quando = (d: string | Date) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(new Date(d));

const TITULO = {
  confirmacao: 'Reserva confirmada',
  lembrete_24h: 'Lembrete: seu horário é amanhã',
  lembrete_2h: 'Lembrete: seu horário é daqui a pouco',
  cancelamento: 'Reserva cancelada',
} as const;

export function montarEmail(job: Job, env: Record<string, string | undefined> = process.env): Email {
  const alvo = { tenantId: job.tenantId, agendamentoId: job.agendamentoId };
  const site = (env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
  const gerenciar = `${site}/#/reserva/${assinarLink('reserva', alvo)}`;
  const parar = `${site}/#/descadastrar/${assinarLink('descadastro', alvo)}`;
  const api = env.API_PUBLIC_URL?.replace(/\/$/, '');

  const linhas = [
    `Olá, ${job.clienteNome}.`,
    `${TITULO[job.tipo]} na ${job.barbearia}.`,
    `${job.servico} com ${job.profissional}, ${quando(job.dataHora)}.`,
  ];
  const acao = job.tipo === 'cancelamento' ? null : 'Ver ou cancelar a reserva';

  return {
    para: job.clienteEmail,
    assunto: `${TITULO[job.tipo]} · ${job.barbearia}`,
    texto: [...linhas, acao ? `${acao}: ${gerenciar}` : '', '', `Não quer mais receber estes avisos? ${parar}`].join('\n'),
    html: `${linhas.map((l) => `<p>${esc(l)}</p>`).join('')}${acao ? `<p><a href="${gerenciar}">${acao}</a></p>` : ''}<p style="font-size:12px;color:#666"><a href="${parar}">Não quero mais receber estes avisos</a></p>`,
    chaveIdempotencia: job.id,
    descadastroUrl: api ? `${api}/api/publico/descadastro?t=${assinarLink('descadastro', alvo)}` : undefined,
  };
}
