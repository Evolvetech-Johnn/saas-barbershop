import { sendError } from '../lib/httpError';
import { escopoProfissional } from '../lib/scope';
import { ComandaService, estornoSchema, novaComandaSchema } from '../services/comandaService';
import { requireAdmin, requireStaff } from '../middlewares/authMiddleware';

// Comanda fechada é imutável: não há PUT nem DELETE. Correção = estorno (admin) + nova comanda.
const comandasRoutes = async (fastify: any, opts: any) => {
  fastify.get('/comandas', { preHandler: requireStaff }, async (request: any, reply: any) => {
    try {
      const escopo = await escopoProfissional(request);
      return reply.send(await ComandaService.getAll(request.tenantId, escopo, request.query?.incluirEstornadas === '1'));
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.get('/comandas/:id', { preHandler: requireStaff }, async (request: any, reply: any) => {
    try {
      const escopo = await escopoProfissional(request);
      const comanda = await ComandaService.getById(request.tenantId, request.params.id, escopo);
      if (!comanda) {
        return reply.status(404).send({ error: 'Comanda não encontrada' });
      }
      return reply.send(comanda);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.post('/comandas', { preHandler: requireStaff }, async (request: any, reply: any) => {
    try {
      const entrada = novaComandaSchema.parse(request.body);
      const escopo = await escopoProfissional(request);
      const nova = await ComandaService.create(request.tenantId, request.user.sub, request.userRole, entrada, escopo);
      return reply.status(201).send(nova);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.post('/comandas/:id/estornar', { preHandler: requireAdmin }, async (request: any, reply: any) => {
    try {
      const { motivo } = estornoSchema.parse(request.body);
      const estornada = await ComandaService.estornar(request.tenantId, request.user.sub, request.params.id, motivo);
      return reply.send(estornada);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });
};

export default comandasRoutes;
