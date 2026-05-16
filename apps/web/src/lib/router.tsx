import { trace } from '@opentelemetry/api';
import { getTracer } from '@otel-ref/telemetry-web';
import { createRouter } from '@tanstack/react-router';
import { routeTree } from '../routeTree.gen';
import { queryClient } from './query-client';

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  context: { queryClient },
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

const tracer = getTracer('web.router');
let routeSpanEnd: (() => void) | undefined;

router.subscribe('onBeforeNavigate', ({ toLocation }) => {
  routeSpanEnd?.();
  const span = tracer.startSpan('route.change', {
    attributes: { 'route.to': toLocation.pathname },
  });
  routeSpanEnd = () => {
    span.end();
    routeSpanEnd = undefined;
  };
});

router.subscribe('onResolved', () => {
  const active = trace.getActiveSpan();
  active?.setAttribute('route.resolved', true);
  routeSpanEnd?.();
});
