import { User } from '@otel-ref/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';

const LoginRequest = z.object({ email: z.string().email() });

export async function userRoutes(app: FastifyInstance): Promise<void> {
  app.post('/auth/login', async (req, reply) => {
    const { email } = LoginRequest.parse(req.body);
    const row = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const user = row[0];
    if (!user) {
      reply.code(401);
      return { error: 'unauthorized', message: 'unknown user' };
    }
    const token = await reply.jwtSign({ sub: user.id, email: user.email, role: user.role });
    return { token };
  });

  app.get('/users/me', { preHandler: [app.authenticate] }, async (req, reply) => {
    const row = await db.select().from(users).where(eq(users.id, req.user.sub)).limit(1);
    const user = row[0];
    if (!user) {
      reply.code(404);
      return { error: 'not_found', message: 'user gone' };
    }
    return User.parse({ id: user.id, email: user.email, name: user.name, role: user.role });
  });
}
