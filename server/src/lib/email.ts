// E-mail transacional pelo Resend, por fetch. Sem chave configurada NADA é enviado nem simulado.
type Env = Record<string, string | undefined>;

export const emailConfigurado = (env: Env = process.env) => Boolean(env.RESEND_API_KEY && env.NOTIFY_FROM_EMAIL);

export interface Email {
  para: string;
  assunto: string;
  texto: string;
  html: string;
  chaveIdempotencia: string;
  descadastroUrl?: string;
}

export type ResultadoEnvio = { ok: true } | { ok: false; definitivo: boolean; erro: string };

export async function enviarEmail(email: Email, env: Env = process.env, buscar: typeof fetch = fetch): Promise<ResultadoEnvio> {
  try {
    const res = await buscar('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': email.chaveIdempotencia,
      },
      body: JSON.stringify({
        from: env.NOTIFY_FROM_EMAIL,
        to: [email.para],
        subject: email.assunto,
        text: email.texto,
        html: email.html,
        headers: email.descadastroUrl
          ? { 'List-Unsubscribe': `<${email.descadastroUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
          : undefined,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return { ok: true };
    // 4xx é erro nosso/do destinatário (não adianta repetir); 429 e 5xx repetem
    // 401/403 é configuração (chave, domínio): repete em vez de descartar a fila
    return { ok: false, definitivo: res.status < 500 && ![401, 403, 429].includes(res.status), erro: `HTTP ${res.status}` };
  } catch {
    return { ok: false, definitivo: false, erro: 'rede' };
  }
}
