import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { createOrder, ordersQuery } from '../lib/queries';

export const Route = createFileRoute('/orders/')({ component: OrdersPage });

function OrdersPage() {
  const [page, setPage] = useState(0);
  const qc = useQueryClient();
  const list = useQuery(ordersQuery(page));

  const create = useMutation({
    mutationFn: (total: number) => createOrder({ customerId: crypto.randomUUID(), total }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['orders'] }),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Orders</h1>
        <button
          type="button"
          onClick={() => create.mutate(Math.round(Math.random() * 10000) / 100)}
          className="rounded bg-slate-900 px-3 py-1.5 text-sm text-white"
        >
          New order
        </button>
      </div>

      {list.isLoading && <p>Loading…</p>}
      {list.error && <p className="text-red-600">{list.error.message}</p>}

      <ul className="divide-y rounded border bg-white">
        {list.data?.items.map((o) => (
          <li key={o.id} className="flex items-center justify-between p-3">
            <Link
              to="/orders/$id"
              params={{ id: o.id }}
              className="font-mono text-sm hover:underline"
            >
              {o.id.slice(0, 8)}
            </Link>
            <span className="text-sm text-slate-500">{o.status}</span>
            <span>${o.total.toFixed(2)}</span>
          </li>
        ))}
      </ul>

      <div className="flex gap-2">
        <button
          type="button"
          disabled={page === 0}
          onClick={() => setPage((p) => p - 1)}
          className="rounded border px-3 py-1 disabled:opacity-50"
        >
          Prev
        </button>
        <button
          type="button"
          onClick={() => setPage((p) => p + 1)}
          className="rounded border px-3 py-1"
        >
          Next
        </button>
      </div>
    </div>
  );
}
