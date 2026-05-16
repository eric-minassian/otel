import { useQueries } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { meQuery, ordersQuery, reportQuery } from '../lib/queries';

export const Route = createFileRoute('/')({ component: Dashboard });

function Dashboard() {
  const [me, orders, report] = useQueries({
    queries: [meQuery(), ordersQuery(0, 5), reportQuery()],
  });

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Card title="Me">
        {me.isLoading ? '…' : me.data ? `${me.data.name} (${me.data.role})` : me.error?.message}
      </Card>
      <Card title="Recent orders">
        {orders.data?.items.length ?? 0} / {orders.data?.total ?? 0}
      </Card>
      <Card title="Revenue">
        {report.data
          ? `$${report.data.totalRevenue.toFixed(2)}`
          : report.error
            ? report.error.message
            : '…'}
      </Card>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded border bg-white p-4 shadow-sm">
      <h3 className="text-sm font-medium text-slate-500">{title}</h3>
      <div className="mt-1 text-lg">{children}</div>
    </div>
  );
}
