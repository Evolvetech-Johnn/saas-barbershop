import { cloudinary } from '../lib/cloudinary';
import { requireAdmin } from '../middlewares/authMiddleware';

const uploadRoutes = async (fastify: any, opts: any) => {
  fastify.post('/upload', { preHandler: requireAdmin }, async (request: any, reply: any) => {
    const file = await request.file();
    if (!file) {
      return reply.status(400).send({ error: 'Nenhum arquivo enviado' });
    }
    if (!file.mimetype.startsWith('image/')) {
      return reply.status(400).send({ error: 'Só imagens são aceitas' });
    }

    try {
      const resultado = await new Promise<any>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: `barbearia-saas/${request.tenantId}`, resource_type: 'image' },
          (error, result) => (error ? reject(error) : resolve(result))
        );
        file.file.pipe(stream);
      });

      return reply.send({ url: resultado.secure_url });
    } catch (error: any) {
      reply.log.error({ err: error }, 'falha no upload');
      return reply.status(500).send({ error: 'Falha no upload da imagem' });
    }
  });
};

export default uploadRoutes;
