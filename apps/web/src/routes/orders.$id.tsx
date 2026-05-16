import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { orderQuery } from '../lib/queries';

export const Route = createFileRoute('/orders/$id')({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(orderQuery(params.id)),
  component: OrderDetail,
});

function OrderDetail() {
  const { id } = Route.useParams();
  const { data } = useSuspenseQuery(orderQuery(id));
  return (
    <div className="space-y-2 rounded border bg-white p-4">
      <h1 className="font-semibold">Order {data.id}</h1>
      <p>
        Customer: <span className="font-mono">{data.customerId}</span>
      </p>
      <p>Total: ${data.total.toFixed(2)}</p>
      <p>Status: {data.status}</p>
      <p>Created: {new Date(data.createdAt).toLocaleString()}</p>
    </div>
  );
}
