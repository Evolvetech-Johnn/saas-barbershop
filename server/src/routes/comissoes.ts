import { sendError } from '../lib/httpError';
import { escopoProfissional } from '../lib/scope';
import { ComissaoService } from '../services/comissaoService';
import { requireAdmin, requireStaff } from '../middlewares/authMiddleware';

const comissoesRoutes = async (fastify: any, opts: any) => {
  fastify.get('/comissoes', { preHandler: requireStaff }, async (request: any, reply: any) => {
    try {
      // barbeiro só vê a própria comissão, ignorando o filtro da query
      const escopo = await escopoProfissional(request);
      const comissoes = await ComissaoService.getAll(request.tenantId, escopo ?? request.query.profissionalId);
      return reply.send(comissoes);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.patch('/comissoes/:id/pagar', { preHandler: requireAdmin }, async (request: any, reply: any) => {
    try {
      const atualizada = await ComissaoService.markAsPaid(request.tenantId, request.params.id);
      if (!atualizada) {
        return reply.status(404).send({ error: 'Comissão não encontrada ou já paga' });
      }
      return reply.send(atualizada);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });
};

export default comissoesRoutes;
