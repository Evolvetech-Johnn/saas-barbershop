import { sendError } from '../lib/httpError';
import { PlanoFidelidadeService } from '../services/planoFidelidadeService';
import { AssinaturaFidelidadeService } from '../services/assinaturaFidelidadeService';
import { requireDesk, requireStaff } from '../middlewares/authMiddleware';

const planosRoutes = async (fastify: any, opts: any) => {
  // Get all Planos Fidelidade
  fastify.get('/planos', { preHandler: requireStaff }, async (request: any, reply: any) => {
    try {
      const planos = await PlanoFidelidadeService.getAll(request.tenantId);
      return reply.send(planos);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  // Get Assinaturas
  fastify.get('/assinaturas', { preHandler: requireDesk }, async (request: any, reply: any) => {
    try {
      const assinaturas = await AssinaturaFidelidadeService.getAtivas(request.tenantId);
      return reply.send(assinaturas);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  // Assinar Cliente
  fastify.post('/assinaturas', { preHandler: requireDesk }, async (request: any, reply: any) => {
    try {
      const { clienteId, planoFidelidadeId } = request.body;
      const assinatura = await AssinaturaFidelidadeService.assinar(request.tenantId, clienteId, planoFidelidadeId);
      return reply.status(201).send(assinatura);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  // Cancelar assinatura
  fastify.patch('/assinaturas/:id/cancelar', { preHandler: requireDesk }, async (request: any, reply: any) => {
    try {
      const assinatura = await AssinaturaFidelidadeService.cancelar(request.tenantId, request.params.id);
      if (!assinatura) {
        return reply.status(404).send({ error: 'Assinatura não encontrada' });
      }
      return reply.send(assinatura);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });
};

export default planosRoutes;
