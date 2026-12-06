import { sendError } from '../lib/httpError';
import { emailConfigurado } from '../lib/email';
import { requireCronSecret } from '../middlewares/cronMiddleware';
import { NotificacaoService } from '../services/notificacaoService';

const notificacoesRoutes = async (fastify: any, opts: any) => {
  // Chamada pelo agendador (.github/workflows/lembretes.yml) a cada poucos minutos.
  fastify.post('/notificacoes/processar', { preHandler: requireCronSecret }, async (_request: any, reply: any) => {
    try {
      if (!emailConfigurado()) return reply.status(503).send({ error: 'Envio de e-mail não configurado. Nada foi enviado.' });
      const resumo = await NotificacaoService.processar();
      // Falha na purga não pode derrubar o envio: loga e segue (a próxima rodada tenta de novo).
      let purgadas = 0;
      try {
        purgadas = await NotificacaoService.purgar();
      } catch (e: any) {
        fastify.log.warn({ err: e?.message }, 'purga de notificações falhou');
      }
      return reply.send({ ...resumo, purgadas });
    } catch (error: any) {
      return sendError(reply, error);
    }
  });
};

export default notificacoesRoutes;
