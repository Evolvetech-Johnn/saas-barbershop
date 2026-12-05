import { sendError } from '../lib/httpError';
import { emailConfigurado } from '../lib/email';
import { requireCronSecret } from '../middlewares/cronMiddleware';
import { NotificacaoService } from '../services/notificacaoService';

const notificacoesRoutes = async (fastify: any, opts: any) => {
  // Chamada pelo agendador (.github/workflows/lembretes.yml) a cada poucos minutos.
  fastify.post('/notificacoes/processar', { preHandler: requireCronSecret }, async (_request: any, reply: any) => {
    try {
      if (!emailConfigurado()) return reply.status(503).send({ error: 'Envio de e-mail não configurado. Nada foi enviado.' });
      return reply.send(await NotificacaoService.processar());
    } catch (error: any) {
      return sendError(reply, error);
    }
  });
};

export default notificacoesRoutes;
