# 4. Instrumenting your own code

Auto-instrumentation gets you a long way for free. Custom instrumentation is for things the framework can't see: business operations, domain events, user/tenant identity.

This doc shows the patterns this repo uses.

## Adding a custom span

The helper in [`packages/telemetry-node/src/index.ts`](../../packages/telemetry-node/src/index.ts):

```ts
export async function withSpan<T>(
  tracerName: string,
  spanName: string,
  attributes: Attributes,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const tracer = getTracer(tracerName);
  return tracer.startActiveSpan(spanName, { attributes }, async (span) => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      recordError(span, err);
      throw err;
    } finally {
      span.end();
    }
  });
}
```

Three things to notice:

1. **`startActiveSpan`** — not `startSpan`. The "active" variant pushes the span onto the context so child operations (DB queries, downstream calls) become its children automatically. If you use `startSpan` you get a detached span that has no children.
2. **Always `end()` in `finally`** — a span that never ends is a memory leak and never gets exported.
3. **Record exceptions and set ERROR status** — both, not one or the other. `recordException` adds an event with the stack trace; `setStatus(ERROR)` marks the span red in the UI.

Used in [`apps/api/src/routes/orders.ts`](../../apps/api/src/routes/orders.ts):

```ts
return withSpan('orders.service', 'order.checkout',
  { 'user.id': req.user.sub, 'order.total': body.total },
  async (span) => {
    const inserted = await db.insert(orders).values(...).returning();
    span.setAttribute('order.id', created.id);
    return toOrder(created);
  },
);
```

The inner `db.insert(...)` becomes a *child* span of `order.checkout` because the pg instrumentation sees the active context.

## Span naming

Conventions that scale:

- **Use a noun.verb format** for business operations: `order.checkout`, `payment.authorize`, `report.generate`
- **Use the OTel-standard low-cardinality template** for HTTP: `GET /orders/:id` (not `GET /orders/abc-123`). Auto-instrumentations do this for you.
- **Don't put dynamic data in names** — put it in attributes. `order.checkout` with `attribute order.id=abc-123`, not `order.checkout.abc-123`.

## Attributes vs events

Two ways to attach data to a span:

- **`setAttribute(key, value)`** — describes the span. Searchable/filterable. Use for: identifiers, status, sizes, counts.
- **`addEvent(name, attributes?)`** — a point-in-time happening inside the span. Timeline-like. Use for: state transitions, retries, cache hits/misses.

Rule of thumb: if you'd put it in a column → attribute. If you'd put it in a log line → event.

## Adding a metric

Defined once, recorded many times. From [`apps/api/src/metrics.ts`](../../apps/api/src/metrics.ts):

```ts
const meter = getMeter('otel-ref.api');

export const ordersCreated = meter.createCounter('orders.created.total', {
  description: 'Number of orders created',
});

export const checkoutDuration = meter.createHistogram('checkout.duration', {
  description: 'End-to-end checkout duration',
  unit: 'ms',
  valueType: ValueType.DOUBLE,
});
```

Recorded inline:

```ts
ordersCreated.add(1, { status: order.status });
checkoutDuration.record(performance.now() - start);
```

### Pick the right instrument

| Instrument | When |
|---|---|
| **Counter** | Monotonic count of events. `orders.created.total`, `errors.total` |
| **UpDownCounter** | Goes up *and* down. `queue.depth`, `active.sessions` |
| **Histogram** | Distribution of values. `request.duration`, `payload.size` |
| **Gauge** (observable) | Current value sampled periodically. `cache.size`, `memory.used` |

### Attributes on metrics = cardinality cost

Every unique attribute combination = a separate time series. `{ status: 'paid' }` and `{ status: 'pending' }` is two series — fine. `{ user_id: 'abc' }` for a million users = a million series — extremely expensive.

Rule: attributes on metrics should be **low cardinality** (status, route, region — < ~100 values). High-cardinality identifiers (user id, request id, order id) belong on **spans**, not metrics.

## Recording errors

In any catch block:

```ts
import { trace } from '@opentelemetry/api';
import { recordError } from '@otel-ref/telemetry-node';

try {
  await doThing();
} catch (err) {
  recordError(trace.getActiveSpan(), err);
  throw err; // rethrow — recording is for telemetry, not handling
}
```

`recordError` does the two-step:
1. `span.recordException(error)` — adds a span event with the stack trace
2. `span.setStatus({ code: ERROR, message })` — marks the span red

The `withSpan` helper does this for you on any throw — manual `recordError` is only needed when you're inside an auto-instrumented span (e.g. an HTTP handler with no `withSpan` wrapper) and want to enrich it.

## Baggage (propagating context across services)

Baggage = key/value data that travels with the trace context across HTTP calls. Different from attributes: attributes live on one span; baggage lives on all spans in the trace, even on downstream services.

Use it for things every span downstream should know about — `user.id`, `tenant.id`, `feature.flag`:

```ts
import { propagation, context } from '@opentelemetry/api';

const baggage = propagation.createBaggage({ 'user.id': { value: userId } });
const ctxWithBaggage = propagation.setBaggage(context.active(), baggage);

await context.with(ctxWithBaggage, async () => {
  await fetch('http://downstream/...'); // baggage header travels
});
```

Downstream services read it with `propagation.getActiveBaggage()`. We have a placeholder for this in [`apps/api/src/routes/orders.ts`](../../apps/api/src/routes/orders.ts) — extend it when you add a second service.

## Browser instrumentation

Same primitives, slightly different ergonomics. From [`packages/telemetry-web/src/helpers.ts`](../../packages/telemetry-web/src/helpers.ts):

```ts
import { withSpan } from '@otel-ref/telemetry-web';

await withSpan('checkout.ui', 'submit.click', { 'cart.size': items.length }, async () => {
  await mutate(items);
});
```

In React-land you also want:
- **Route changes as spans** — see [`apps/web/src/lib/router.tsx`](../../apps/web/src/lib/router.tsx)
- **Errors via error boundaries** — see [`apps/web/src/components/error-boundary.tsx`](../../apps/web/src/components/error-boundary.tsx)
- **Web Vitals as metrics** — see [`packages/telemetry-web/src/web-vitals.ts`](../../packages/telemetry-web/src/web-vitals.ts)

## Don't over-instrument

A few anti-patterns:

- **Span per function call** — turns trace UIs into noise. Span what's interesting: I/O boundaries, business operations, parallel work.
- **Attributes for everything** — you pay in storage and you tank query performance. Add attributes you'll actually filter by.
- **Logs as spans** — if you want to record a point-in-time event during a span, use `span.addEvent`, not a new span.
- **Custom metric for everything in the stack** — start with `http.server.duration` (auto-instrumented). Add business metrics where the framework can't see the meaning.

---

Next → [05 — Best practices](./05-best-practices.md)
