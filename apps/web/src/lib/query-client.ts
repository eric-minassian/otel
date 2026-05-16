import { trace } from '@opentelemetry/api';
import { recordError } from '@otel-ref/telemetry-web';
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, err) => {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) return false;
        return failureCount < 2;
      },
    },
    mutations: { retry: 0 },
  },
  queryCache: new QueryCache({
    onError: (err) => recordError(trace.getActiveSpan(), err),
  }),
  mutationCache: new MutationCache({
    onError: (err) => recordError(trace.getActiveSpan(), err),
  }),
});

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly traceId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
