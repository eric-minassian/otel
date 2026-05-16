import { initTelemetry, reportWebVitals } from '@otel-ref/telemetry-web';
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { env } from './env';
import { queryClient } from './lib/query-client';
import { router } from './lib/router';
import './styles.css';

initTelemetry({
  serviceName: 'web',
  serviceVersion: env.serviceVersion,
  environment: env.environment,
  collectorUrl: env.collectorUrl,
  propagateTraceHeaderCorsUrls: [new RegExp(env.apiBaseUrl), /localhost/],
});
reportWebVitals();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('root element missing');
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  </StrictMode>,
);
