import { AppError, sendError } from '../lib/httpError';
import { escopoProfissional } from '../lib/scope';
import { AgendamentoService, atualizaAgendamentoSchema, novoAgendamentoSchema } from '../services/agendamentoService';
import { requireStaff } from '../middlewares/authMiddleware';

const STAFF_ROLES = ['admin', 'recepcao', 'profissional'];

const agendamentosRoutes = async (fastify: any, opts: any) => {
  // Lista (barbeiro vê só a própria agenda)
  fastify.get('/agendamentos', { preHandler: requireStaff }, async (request: any, reply: any) => {
    try {
      const { startDate, endDate } = request.query;
      const escopo = await escopoProfissional(request);
      const agendamentos = await AgendamentoService.getAll(request.tenantId, startDate, endDate, escopo);
      return reply.send(agendamentos);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.get('/agendamentos/:id', { preHandler: requireStaff }, async (request: any, reply: any) => {
    try {
      const escopo = await escopoProfissional(request);
      const agendamento = await AgendamentoService.getById(request.tenantId, request.params.id, escopo);
      if (!agendamento) {
        return reply.status(404).send({ error: 'Agendamento não encontrado' });
      }
      return reply.send(agendamento);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  // Disponibilidade — pública: a página de agendamento usa isso pra só mostrar
  // horários realmente livres, em vez do cliente escolher um horário e
  // descobrir só na hora de confirmar que o profissional já está ocupado.
  fastify.get('/agendamentos/disponibilidade', async (request: any, reply: any) => {
    try {
      const tenantId = request.headers['x-tenant-id'] as string;
      if (!tenantId) {
        return reply.status(400).send({ error: 'Tenant ID is required' });
      }
      const { profissionalId, data, duracaoMinutos } = request.query;
      if (!profissionalId || !data || !duracaoMinutos) {
        return reply.status(400).send({ error: 'profissionalId, data e duracaoMinutos são obrigatórios' });
      }
      const horarios = await AgendamentoService.getHorariosDisponiveis(tenantId, profissionalId, data, Number(duracaoMinutos));
      return reply.send(horarios);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  // Create — pública: usada pelo cliente final na página de agendamento (sem login) e pelo balcão.
  // Com sessão de funcionário válida, o tenant vem do JWT; sem sessão, do x-tenant-id (vitrine).
  // Duração, status e tenant nunca vêm do corpo; tudo é validado contra o catálogo do tenant.
  fastify.post(
    '/agendamentos',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request: any, reply: any) => {
      try {
        let tenantId = request.headers['x-tenant-id'] as string;
        let staff = false;
        let createdBy: string | undefined;
        if (request.headers.authorization) {
          try {
            await request.jwtVerify();
            if (STAFF_ROLES.includes(request.user?.role) && request.user?.tenantId) {
              tenantId = request.user.tenantId;
              staff = true;
              createdBy = request.user.sub;
            }
          } catch {
            // token inválido/expirado: trata como visitante
          }
        }
        if (!tenantId) {
          return reply.status(400).send({ error: 'Tenant ID is required' });
        }
        if (request.body?.website) throw new AppError('Requisição inválida.', 400); // honeypot
        const entrada = novoAgendamentoSchema.parse(request.body);
        const novo = await AgendamentoService.create(tenantId, entrada, { staff, createdBy });
        return reply.status(201).send(novo);
      } catch (error: any) {
        return sendError(reply, error);
      }
    }
  );

  fastify.put('/agendamentos/:id', { preHandler: requireStaff }, async (request: any, reply: any) => {
    try {
      const escopo = await escopoProfissional(request);
      const dados = atualizaAgendamentoSchema.parse(request.body);
      const atualizado = await AgendamentoService.update(request.tenantId, request.params.id, dados, escopo);
      if (!atualizado) {
        return reply.status(404).send({ error: 'Agendamento não encontrado' });
      }
      return reply.send(atualizado);
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.delete('/agendamentos/:id', { preHandler: requireStaff }, async (request: any, reply: any) => {
    try {
      const escopo = await escopoProfissional(request);
      const deletado = await AgendamentoService.softDelete(request.tenantId, request.params.id, escopo);
      if (!deletado) {
        return reply.status(404).send({ error: 'Agendamento não encontrado' });
      }
      return reply.send({ success: true });
    } catch (error: any) {
      return sendError(reply, error);
    }
  });
};

export default agendamentosRoutes;
