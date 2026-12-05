import fastifyJwt from '@fastify/jwt';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyMultipart from '@fastify/multipart';
import fastifyAutoload from '@fastify/autoload';
import path from 'path';
import dotenv from 'dotenv';
import { connectDatabase, disconnectDatabase } from './config/database';
import { assertEnv, jwtSecret } from './lib/env';
import { errorResponse } from './lib/httpError';
import { limparUrl } from './lib/logs';
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

  // Use a require import here to avoid TypeScript issues with Fastify's callable type in this project setup.
  // This keeps runtime behavior intact while avoiding a compile-time mismatch with the installed types.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Fastify: any = require('fastify');
  const server = Fastify({
    // em produção há um proxy na frente: sem isto o limite de requisições é compartilhado entre todos
    trustProxy: process.env.NODE_ENV === 'production' ? Number(process.env.TRUST_PROXY_HOPS || 1) : false,
    // o log de requisição não leva corpo nem cabeçalhos; tokens de link na URL são ocultados
    logger: { serializers: { req: (r: any) => ({ method: r.method, url: limparUrl(r.url) }) } },
  });

async function bootstrap() {
  try {
    // Erros não tratados (ex.: ZodError em body inválido): nunca devolver a mensagem interna
    server.setErrorHandler((error: any, _req: any, reply: any) => {
      if (error.name !== 'ZodError' && error.name !== 'AppError' && error.statusCode >= 400 && error.statusCode < 500) {
        return reply.status(error.statusCode).send({ error: error.statusCode === 429 ? 'Muitas requisições. Aguarde um instante.' : 'Requisição inválida.' });
      }
      const { status, body } = errorResponse(error);
      if (status >= 500) server.log.error({ err: error }, 'erro não tratado');
      return reply.status(status).send(body);
    });

    assertEnv(); // em produção falha no boot se faltar variável ou o JWT for fraco
    await connectDatabase();

    // Register plugins
    await server.register(fastifyCors, {
      origin: process.env.FRONTEND_URL || 'http://localhost:5173',
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'], // o padrão do plugin não inclui PUT/PATCH/DELETE
    });
    await server.register(fastifyHelmet);
    await server.register(fastifyJwt, {
      secret: jwtSecret(),
      // o token de renovação (7 dias) nunca vale como acesso em jwtVerify()
      trusted: (_req: any, token: any) => token.typ !== 'refresh',
    });
    await server.register(fastifyRateLimit, {
      max: 100,
      timeWindow: '1 minute',
    });
    await server.register(fastifyMultipart, {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 }, // 5MB, um arquivo por request
    });

    // Guarda o corpo bruto para a verificação de assinatura do webhook da Stripe
    // (stripe.webhooks.constructEvent precisa dos bytes originais, não do JSON já parseado).
    server.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req: any, body: Buffer, done: any) => {
      req.rawBody = body;
      try {
        done(null, body.length ? JSON.parse(body.toString('utf8')) : {});
      } catch (err) {
        done(err as Error, undefined);
      }
    });

    // Autoload routes from src/routes
    await server.register(fastifyAutoload, {
      dir: path.join(__dirname, 'routes'),
      options: { prefix: '/api' },
    });

    // Health check
    server.get('/api/health', async (req, reply) => {
      // checa o banco; nunca devolve detalhe do erro
      try {
        const { supabase } = await import('./lib/supabase');
        const { error } = await supabase.from('tenants').select('id').limit(1);
        if (error) throw error;
        return { status: 'ok', db: 'ok' };
      } catch (err) {
        server.log.error({ err }, 'health: banco indisponível');
        return reply.status(503).send({ status: 'degraded', db: 'down' });
      }
    });

    await server.listen({ port: Number(process.env.PORT) || 3001, host: '0.0.0.0' });
  } catch (err) {
    server.log.error(err);
    await disconnectDatabase();
    process.exit(1);
  }
}

bootstrap();

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('[APP] SIGTERM received, shutting down gracefully');
  await disconnectDatabase();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('[APP] SIGINT received, shutting down gracefully');
  await disconnectDatabase();
  process.exit(0);
});
