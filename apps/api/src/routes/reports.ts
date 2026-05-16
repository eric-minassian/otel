import { Report } from '@otel-ref/shared';
import { withSpan } from '@otel-ref/telemetry-node';
import { desc, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { db } from '../db/client.js';
import { orders } from '../db/schema.js';
import { reportDuration } from '../metrics.js';

export async function reportRoutes(app: FastifyInstance): Promise<void> {
  app.get('/reports/heavy', { preHandler: [app.authenticate] }, async (req, reply) => {
    if (req.user.role !== 'admin') {
      reply.code(403);
      return { error: 'forbidden', message: 'admin only' };
    }
    const start = performance.now();

    const report = await withSpan('reports.service', 'report.heavy', {}, async (span) => {
      // Intentional artificial latency to exercise spans + sampling
      await new Promise((r) => setTimeout(r, 250));

      const totals = await withSpan('reports.service', 'report.aggregate.totals', {}, async () => {
        const row = await db
          .select({
            totalRevenue: sql<string>`coalesce(sum(${orders.total}), 0)`,
            orderCount: sql<number>`count(*)::int`,
          })
          .from(orders);
        return row[0] ?? { totalRevenue: '0', orderCount: 0 };
      });

      const topCustomers = await withSpan(
        'reports.service',
        'report.aggregate.top_customers',
        {},
        async () => {
          const rows = await db
            .select({
              customerId: orders.customerId,
              revenue: sql<string>`sum(${orders.total})`,
            })
            .from(orders)
            .groupBy(orders.customerId)
            .orderBy(desc(sql`sum(${orders.total})`))
            .limit(5);
          return rows.map((r) => ({ customerId: r.customerId, revenue: Number(r.revenue) }));
        },
      );

      span.setAttribute('report.order_count', totals.orderCount);
      return Report.parse({
        generatedAt: new Date().toISOString(),
        totalRevenue: Number(totals.totalRevenue),
        orderCount: totals.orderCount,
        topCustomers,
      });
    });

    reportDuration.record(performance.now() - start);
    return report;
  });
}
