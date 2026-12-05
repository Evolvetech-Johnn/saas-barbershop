// Rotas sem sessão acionadas pelo link do e-mail. A autorização é o token assinado (lib/links.ts).
import { AppError, sendError } from '../lib/httpError';
import { TipoLink, verificarLink } from '../lib/links';
import { ReservaService } from '../services/reservaService';

function alvoDe(tipo: TipoLink, token: unknown) {
  const alvo = verificarLink(tipo, token);
  if (!alvo) throw new AppError('Link inválido.', 400);
  return alvo;
}

const limite = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

const publicoRoutes = async (fastify: any, opts: any) => {
  // One-click (RFC 8058): o provedor de e-mail faz POST form-urlencoded direto na API.
  fastify.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req: any, _body: string, done: any) => done(null, {}));

  fastify.post('/publico/reserva/consultar', limite, async (request: any, reply: any) => {
    try {
      return reply.send(await ReservaService.consultar(alvoDe('reserva', request.body?.token)));
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.post('/publico/reserva/cancelar', limite, async (request: any, reply: any) => {
    try {
      await ReservaService.cancelar(alvoDe('reserva', request.body?.token));
      return reply.send({ success: true });
    } catch (error: any) {
      return sendError(reply, error);
    }
  });

  fastify.post('/publico/descadastro', limite, async (request: any, reply: any) => {
    try {
      await ReservaService.descadastrar(alvoDe('descadastro', request.body?.token ?? request.query?.t));
      return reply.send({ success: true });
    } catch (error: any) {
      return sendError(reply, error);
    }
  });
};

export default publicoRoutes;
