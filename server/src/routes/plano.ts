import { sendError } from '../lib/httpError';
import { requireAdmin } from '../middlewares/authMiddleware';
import { usoDoPlano } from '../services/planoUsoService';

const planoRoutes = async (fastify: any, opts: any) => {
  fastify.get('/plano/uso', { preHandler: requireAdmin }, async (request: any, reply: any) => {
    try {
      return reply.send(await usoDoPlano(request.tenantId));
    } catch (error: any) {
      return sendError(reply, error);
    }
  });
};

export default planoRoutes;
