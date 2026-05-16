import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import { trace } from '@opentelemetry/api';
import { type FastifyError, type FastifyReply, type FastifyRequest, fastify } from 'fastify';
import { registerAuth } from './auth.js';
import { config } from './config.js';
import { loggerOptions } from './logger.js';
import { orderRoutes } from './routes/orders.js';
import { reportRoutes } from './routes/reports.js';
import { userRoutes } from './routes/users.js';

async function build() {
  const app = fastify({ logger: loggerOptions, disableRequestLogging: false });

  await app.register(cors, { origin: config.CORS_ORIGIN.split(',') });
  await app.register(sensible);
  await registerAuth(app);

  app.get('/health', { logLevel: 'warn' }, async () => ({ ok: true }));

  app.setErrorHandler((err: FastifyError, req: FastifyRequest, reply: FastifyReply) => {
    const span = trace.getActiveSpan();
    span?.recordException(err);
    req.log.error({ err }, 'request failed');
    const status = err.statusCode ?? 500;
    reply.code(status).send({
      error: status >= 500 ? 'internal_error' : err.name,
      message: err.message,
      traceId: span?.spanContext().traceId,
    });
  });

  await app.register(orderRoutes);
  await app.register(userRoutes);
  await app.register(reportRoutes);

  return app;
}

const app = await build();
try {
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (err) {
  app.log.error({ err }, 'failed to start');
  process.exit(1);
}
