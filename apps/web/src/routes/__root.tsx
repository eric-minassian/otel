import type { QueryClient } from '@tanstack/react-query';
import { Link, Outlet, createRootRouteWithContext } from '@tanstack/react-router';
import { ErrorBoundary } from '../components/error-boundary';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootLayout,
});

function RootLayout() {
  return (
    <div className="min-h-screen">
      <nav className="border-b bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
          <span className="font-semibold">OTel Reference</span>
          <Link to="/" className="text-sm hover:underline">
            Dashboard
          </Link>
          <Link to="/orders" className="text-sm hover:underline">
            Orders
          </Link>
          <Link to="/me" className="text-sm hover:underline">
            Me
          </Link>
          <Link to="/reports" className="text-sm hover:underline">
            Reports
          </Link>
        </div>
      </nav>
      <main className="mx-auto max-w-5xl px-4 py-6">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}
