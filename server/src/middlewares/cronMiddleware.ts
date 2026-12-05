import crypto from 'crypto';

const digest = (s: string) => crypto.createHash('sha256').update(s).digest();

/** Segredo do agendador, comparado em tempo constante. Sem CRON_SECRET configurado, tudo é negado. */
export const requireCronSecret = async (request: any, reply: any) => {
  const segredo = process.env.CRON_SECRET;
  const recebido = String(request.headers.authorization || '');
  if (!segredo || !crypto.timingSafeEqual(digest(recebido), digest(`Bearer ${segredo}`))) {
    return reply.code(401).send({ error: 'Unauthorized' });
  }
};
