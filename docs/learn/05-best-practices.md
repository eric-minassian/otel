# 5. Best practices

The patterns this repo demonstrates, with the reasoning behind each.

## Initialize the SDK before any other import

Auto-instrumentations work by monkey-patching modules at import time. If `fastify` is imported before `@opentelemetry/instrumentation-fastify` has registered, the patch misses.

Two ways to guarantee order:

**Node `--import` flag** (what we do):
```bash
node --import @otel-ref/telemetry-node/register dist/server.js
```
[`packages/telemetry-node/src/register.ts`](../../packages/telemetry-node/src/register.ts) is a side-effect-only file that calls `initTelemetry`. `--import` runs it before any application code.

**Browser top-of-`main.tsx`**:
```ts
// FIRST thing
initTelemetry({...});
// then everything else
createRoot(...).render(...)
```
See [`apps/web/src/main.tsx`](../../apps/web/src/main.tsx).

Common bug symptom: "my fetch calls aren't generating spans." Means the SDK initialized after fetch was wrapped, or `propagateTraceHeaderCorsUrls` doesn't match your URL.

## Sample traces, don't record every one

100% sampling in prod is expensive (storage, ingest costs, X-Ray quota) and rarely useful (most traces are normal). Two strategies:

**Head sampling** — decide at trace creation. Fast, but loses error context if the error happens after the sampling decision.

```ts
new ParentBasedSampler({
  root: new TraceIdRatioBasedSampler(0.1) // keep 10%
})
```

`ParentBased` means: "if a parent context tells us this trace is being sampled, follow it; otherwise apply our own ratio." This keeps traces consistent — either the whole trace is recorded or none of it.

**Tail sampling** — happens at the collector, after all spans for a trace are seen. Lets you do smart things like "keep all error traces + 10% of the rest." Costs more memory (collector buffers traces for `decision_wait` seconds).

In this repo:
- API uses head sampling at the SDK ([`packages/telemetry-node/src/sdk.ts`](../../packages/telemetry-node/src/sdk.ts))
- Gateway collector uses tail sampling for browser traces ([`collector/gateway.yaml`](../../collector/gateway.yaml))

A common production pattern: sample 100% in dev, low ratio in prod, override via env var (`OTEL_SAMPLE_RATIO=1.0`) for incident debugging.

## Always set resource attributes

Without them, every span is from "an unknown service" and your traces are an unsearchable mess.

Mandatory:
- `service.name` — required by spec
- `service.version` — inject from your build (`git rev-parse HEAD`)
- `deployment.environment.name` — `dev` / `staging` / `prod`

Strongly recommended (auto-populated by detectors):
- `cloud.*` — region, account
- `container.*` — container id, image
- `host.*` — host name, arch

See [`packages/telemetry-node/src/sdk.ts`](../../packages/telemetry-node/src/sdk.ts) for the detector list.

## Use semantic conventions

OTel publishes standard names: `http.request.method`, `db.system`, `messaging.destination.name`, etc. Use them — dashboards, processors, and tools recognize them. Don't reinvent (`request.http_method`, `db.kind`).

```ts
import { ATTR_HTTP_REQUEST_METHOD, ATTR_DB_SYSTEM } from '@opentelemetry/semantic-conventions';
```

For domain-specific things (no spec exists), invent your own with a clear prefix: `order.id`, `tenant.id`, `payment.provider`.

## Correlate logs with traces

Every log line in your service should carry `trace_id` and `span_id`. Two reasons:

1. From a slow trace, you can find every log that happened during it
2. From a noisy log, you can jump to the full trace it belongs to

In Pino it's three lines in [`apps/api/src/logger.ts`](../../apps/api/src/logger.ts):

```ts
formatters: {
  log(obj) {
    const span = trace.getActiveSpan();
    if (!span) return obj;
    const ctx = span.spanContext();
    return { ...obj, trace_id: ctx.traceId, span_id: ctx.spanId };
  },
},
```

Other loggers (winston, bunyan, console wrappers) have equivalent hooks.

## Scrub PII at the collector, not in app code

If every app has to remember to redact `authorization` headers and hash emails, one team will forget. Do it once in the collector pipeline:

```yaml
processors:
  attributes/pii_scrub:
    actions:
      - { key: http.request.header.authorization, action: delete }
      - { key: http.request.header.cookie, action: delete }
      - { key: user.email, action: hash }
```

See [`collector/sidecar.yaml`](../../collector/sidecar.yaml).

## Graceful shutdown

When ECS sends `SIGTERM`, you have ~30 seconds before `SIGKILL`. Without explicit shutdown, the last batch of spans (often the ones from the request that crashed) dies in memory.

```ts
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => sdk.shutdown().finally(() => process.exit(0)));
}
```

See [`packages/telemetry-node/src/sdk.ts`](../../packages/telemetry-node/src/sdk.ts).

## Run a collector — don't export from the SDK directly

Tempting shortcut: point the SDK exporter at your backend (Honeycomb, X-Ray) directly. Don't.

Reasons you'll regret it:
- Vendor change requires redeploying every service
- No central place for PII redaction, sampling, attribute enrichment
- Backend outage back-pressures your apps
- You re-implement the collector's queueing/retry/batching badly

Pattern: app → local collector → backend. Always.

## Cardinality discipline on metrics

Metric attributes multiply. `{ region: 'us-east-1', status: 'ok' }` is one series. Add `{ user_id: '...' }` with 1M users → 1M series.

Rules:
- Status/route/region/tier → OK as metric attributes
- Identifiers (user, order, request) → put on spans, not metrics
- For "high-cardinality breakdowns by user" use logs or traces, not metrics

## Don't trust the wire on incoming `traceparent`

Public APIs: untrusted clients can spoof `traceparent` to inject themselves into your traces or DoS your backend with fake high-cardinality data.

Mitigations:
- For browser → API, sample at the collector (tail sampling) so weird IDs get dropped
- For genuinely public APIs, strip incoming `traceparent` at the edge (CloudFront/ALB) and start a fresh trace

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| SDK initialized after app imports | Auto-instrumentations silently no-op | Use `--import` / put `initTelemetry` first in `main.tsx` |
| Using `startSpan` instead of `startActiveSpan` | Spans have no children | Use the helpers in this repo (`withSpan`) |
| Forgetting `span.end()` | Memory leak, span never exported | Always end in `finally` |
| 100% sampling in prod | Storage costs + backend throttling | Use `ParentBased(TraceIdRatio(0.1))` |
| High-cardinality metric attributes | Backend bill explodes | Move to span attributes |
| Logging without trace context | Logs are unconnected to traces | Pino `formatters.log` reads active span |
| Recording errors without setting span status | Span looks green in UI but had an error | Use `recordError` helper (does both) |
| Browser SDK with `propagateTraceHeaderCorsUrls: undefined` | No `traceparent` injected → trace breaks at the network | Set explicitly (we use `[/.*/]` in dev) |

---

← [Back to index](./README.md)
