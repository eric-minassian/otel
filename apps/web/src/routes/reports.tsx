import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { reportQuery } from '../lib/queries';

export const Route = createFileRoute('/reports')({ component: ReportsPage });

function ReportsPage() {
  const report = useQuery(reportQuery());
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">Heavy report (admin)</h1>
      {report.isLoading && <p>Crunching numbers…</p>}
      {report.error && <p className="text-red-600">{report.error.message}</p>}
      {report.data && (
        <div className="space-y-2 rounded border bg-white p-4">
          <p>Generated: {new Date(report.data.generatedAt).toLocaleString()}</p>
          <p>Total revenue: ${report.data.totalRevenue.toFixed(2)}</p>
          <p>Order count: {report.data.orderCount}</p>
          <h2 className="font-medium">Top customers</h2>
          <ul className="space-y-1">
            {report.data.topCustomers.map((c) => (
              <li key={c.customerId} className="font-mono text-sm">
                {c.customerId.slice(0, 8)} · ${c.revenue.toFixed(2)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
