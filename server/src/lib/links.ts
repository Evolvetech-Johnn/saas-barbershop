// Links assinados que vão no e-mail (cancelar reserva, descadastrar). O token carrega só ids:
// nada de e-mail ou telefone na URL.
import crypto from 'crypto';
import { jwtSecret } from './env';

export type TipoLink = 'reserva' | 'descadastro';
export interface Alvo {
  tenantId: string;
  agendamentoId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function chave(env: Record<string, string | undefined> = process.env): Buffer {
  const segredo = env.LINK_SECRET || jwtSecret(env);
  return Buffer.from(crypto.hkdfSync('sha256', segredo, 'barbearia-saas', 'links-publicos', 32));
}

const hmac = (conteudo: string) => crypto.createHmac('sha256', chave()).update(conteudo).digest('base64url');

export function assinarLink(tipo: TipoLink, alvo: Alvo): string {
  const conteudo = Buffer.from(`${tipo}.${alvo.tenantId}.${alvo.agendamentoId}`).toString('base64url');
  return `${conteudo}.${hmac(conteudo)}`;
}

export function verificarLink(tipo: TipoLink, token: unknown): Alvo | null {
  if (typeof token !== 'string' || token.length > 400) return null;
  const [conteudo, assinatura, resto] = token.split('.');
  if (!conteudo || !assinatura || resto !== undefined) return null;
  const esperada = Buffer.from(hmac(conteudo));
  const recebida = Buffer.from(assinatura);
  if (esperada.length !== recebida.length || !crypto.timingSafeEqual(esperada, recebida)) return null;
  const [t, tenantId, agendamentoId] = Buffer.from(conteudo, 'base64url').toString('utf8').split('.');
  if (t !== tipo || !UUID.test(tenantId || '') || !UUID.test(agendamentoId || '')) return null;
  return { tenantId, agendamentoId };
}
