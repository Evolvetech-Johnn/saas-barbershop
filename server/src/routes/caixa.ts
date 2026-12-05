import { sendError } from '../lib/httpError';
import { requireAdmin, requireDesk } from '../middlewares/authMiddleware';
import { abrirCaixaSchema, CaixaService, fecharCaixaSchema, lancamentoSchema } from '../services/caixaService';

const caixaRoutes = async (fastify: any, opts: any) => {
  fastify.get('/caixa/atual', { preHandler: requireDesk }, async (request: any, reply: any) => {
    try {
      return reply.send(await CaixaService.atual(request.tenantId));
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.get('/caixa/historico', { preHandler: requireAdmin }, async (request: any, reply: any) => {
    try {
      return reply.send(await CaixaService.historico(request.tenantId));
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.post('/caixa/abrir', { preHandler: requireDesk }, async (request: any, reply: any) => {
    try {
      await CaixaService.abrir(request.tenantId, request.user.sub, abrirCaixaSchema.parse(request.body));
      return reply.status(201).send(await CaixaService.atual(request.tenantId));
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.post('/caixa/movimentos', { preHandler: requireDesk }, async (request: any, reply: any) => {
    try {
      await CaixaService.lancar(request.tenantId, request.user.sub, lancamentoSchema.parse(request.body));
      return reply.status(201).send(await CaixaService.atual(request.tenantId));
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.post('/caixa/fechar', { preHandler: requireDesk }, async (request: any, reply: any) => {
    try {
      await CaixaService.fechar(request.tenantId, request.user.sub, fecharCaixaSchema.parse(request.body));
      return reply.send(await CaixaService.atual(request.tenantId));
    } catch (error: any) {
      return sendError(reply, error);
    }
  });
};

export default caixaRoutes;
