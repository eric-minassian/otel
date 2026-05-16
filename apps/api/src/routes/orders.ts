import { propagation, trace } from '@opentelemetry/api';
import { CreateOrderRequest, Order, type OrderListResponse } from '@otel-ref/shared';
import { withSpan } from '@otel-ref/telemetry-node';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/client.js';
import { orders } from '../db/schema.js';
import { checkoutDuration, ordersCreated } from '../metrics.js';

const ListQuery = z.object({
  page: z.coerce.number().int().nonnegative().default(0),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  status: z.enum(['pending', 'paid', 'shipped', 'cancelled']).optional(),
});

export async function orderRoutes(app: FastifyInstance): Promise<void> {
  app.get('/orders', { preHandler: [app.authenticate] }, async (req) => {
    const { page, pageSize, status } = ListQuery.parse(req.query);
    const userId = req.user.sub;

    propagation.getActiveBaggage();
    trace.getActiveSpan()?.setAttributes({ 'user.id': userId, 'orders.page': page });

    return withSpan(
      'orders.service',
      'orders.list',
      { 'orders.page': page, 'orders.page_size': pageSize },
      async () => {
        const where = and(
          eq(orders.customerId, userId),
          status ? eq(orders.status, status) : undefined,
        );
        const [items, totalRow] = await Promise.all([
          db
            .select()
            .from(orders)
            .where(where)
            .orderBy(desc(orders.createdAt))
            .limit(pageSize)
            .offset(page * pageSize),
          db.select({ count: sql<number>`count(*)::int` }).from(orders).where(where),
        ]);
        const payload: OrderListResponse = {
          items: items.map(toOrder),
          page,
          pageSize,
          total: totalRow[0]?.count ?? 0,
        };
        return payload;
      },
    );
  });

  app.get('/orders/:id', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const row = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!row[0]) {
      reply.code(404);
      return { error: 'not_found', message: `order ${id} not found` };
    }
    return toOrder(row[0]);
  });

  app.post('/orders', { preHandler: [app.authenticate] }, async (req, reply) => {
    const body = CreateOrderRequest.parse(req.body);
    const start = performance.now();

    const order = await withSpan(
      'orders.service',
      'order.checkout',
      { 'user.id': req.user.sub, 'order.total': body.total },
      async (span) => {
        const inserted = await db
          .insert(orders)
          .values({ customerId: body.customerId, total: String(body.total) })
          .returning();
        const created = inserted[0];
        if (!created) throw new Error('insert returned no rows');
        span.setAttribute('order.id', created.id);
        return toOrder(created);
      },
    );

    ordersCreated.add(1, { status: order.status });
    checkoutDuration.record(performance.now() - start);
    reply.code(201);
    return order;
  });
}

function toOrder(row: typeof orders.$inferSelect): Order {
  return Order.parse({
    id: row.id,
    customerId: row.customerId,
    total: Number(row.total),
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  });
}
