# 3. Code walkthrough

A guided tour of every file that touches OpenTelemetry in this repo.

## Node SDK setup

**[`packages/telemetry-node/src/sdk.ts`](../../packages/telemetry-node/src/sdk.ts)** — wires everything up.

Key bits to look at:

- **Resource attributes** (lines ~45–50) — `service.name`, `service.version`, `deployment.environment`. These appear on every span/metric/log this process emits.
- **Resource detectors** — `awsEcsDetector`, `containerDetector`, `envDetector`, etc. They populate `cloud.*`, `container.*`, `host.*` automatically when you run in ECS, no code needed.
- **`AWSXRayIdGenerator`** — X-Ray is picky: trace IDs must start with the current epoch time. This swap-in makes our standard OTel traces X-Ray-compatible.
- **`AWSXRayPropagator`** — accepts both W3C `traceparent` and X-Ray's own `X-Amzn-Trace-Id` header.
- **`ParentBasedSampler(TraceIdRatioBasedSampler(...))`** — sampling. See [05-best-practices](./05-best-practices.md).
- **`getNodeAutoInstrumentations()`** — pulls in dozens of library auto-instrumentations at once. We disable `fs` (too noisy) and ignore `/health`/`/metrics` HTTP routes.
- **Graceful shutdown** — `SIGTERM`/`SIGINT` calls `sdk.shutdown()` to flush queued spans before exit. Without this, the last batch dies in memory when ECS kills the task.

**[`packages/telemetry-node/src/register.ts`](../../packages/telemetry-node/src/register.ts)** — single side-effect import. The API runs as `node --import @otel-ref/telemetry-node/register dist/server.js` so this loads *before* any other import. That matters because auto-instrumentations monkey-patch modules at require time — you must initialize before importing fastify / pg / etc.

**[`packages/telemetry-node/src/index.ts`](../../packages/telemetry-node/src/index.ts)** — thin helpers (`withSpan`, `recordError`, `getTracer`). These exist so app code doesn't need to know about `SpanStatusCode` ceremony.

## Web SDK setup

**[`packages/telemetry-web/src/sdk.ts`](../../packages/telemetry-web/src/sdk.ts)** — the browser equivalent.

What's different from Node:

- **`ZoneContextManager`** instead of `AsyncLocalStorage` — propagates context across browser async boundaries (microtasks, timers).
- **Auto-instrumentations**: `document-load` (page load timings), `fetch` + `xml-http-request` (every request), `user-interaction` (click/submit).
- **`session.id`** resource attribute — UUID kept in `sessionStorage`. Lets you find all traces from one user session.
- **`propagateTraceHeaderCorsUrls`** — the fetch instrumentation only injects `traceparent` on URLs matching this list. In dev we allow all; in prod you'd whitelist your own API origins.
- **`BatchSpanProcessor`** has bigger queues (`maxQueueSize: 2048`) because browser CPU is precious and we want to amortize export costs.

**[`packages/telemetry-web/src/web-vitals.ts`](../../packages/telemetry-web/src/web-vitals.ts)** — Web Vitals → OTel metrics. The `web-vitals` library fires callbacks for CLS/LCP/INP/FCP/TTFB. We record each into a histogram with the rating (`good`/`needs-improvement`/`poor`) as an attribute. Now your Web Vitals live in the same backend as everything else.

## App code

**[`apps/api/src/server.ts`](../../apps/api/src/server.ts)** — almost no OTel code, by design. Fastify is auto-instrumented. The only explicit touch is the error handler reading the active span to attach `traceId` to the error response so the browser can log it.

**[`apps/api/src/logger.ts`](../../apps/api/src/logger.ts)** — the log/trace bridge. `formatters.log` is a Pino feature that lets you transform every log record. We read `trace.getActiveSpan()` and stamp the IDs:

```ts
log(obj) {
  const span = trace.getActiveSpan();
  if (!span) return obj;
  const ctx = span.spanContext();
  return { ...obj, trace_id: ctx.traceId, span_id: ctx.spanId };
}
```

Every log line written during a request now has the IDs needed to correlate it with the trace in X-Ray. One of the highest leverage 8 lines in the repo.

**[`apps/api/src/routes/orders.ts`](../../apps/api/src/routes/orders.ts)** — example of mixing auto + custom instrumentation:

- The HTTP span is auto-instrumented (we did nothing)
- The pg query span is auto-instrumented (we did nothing)
- The `order.checkout` and `orders.list` spans are ours — wrapped in `withSpan(...)` to make business operations visible in the trace tree, not just framework noise

**[`apps/api/src/metrics.ts`](../../apps/api/src/metrics.ts)** — defines business metrics:

```ts
export const ordersCreated = meter.createCounter('orders.created.total', { ... });
export const checkoutDuration = meter.createHistogram('checkout.duration', { ... });
```

Counter for events, histogram for latencies. Recorded inline in route handlers (`ordersCreated.add(1, { status })`). The naming follows the convention `domain.action.units` — pluralize the count, suffix units (`_total`, `_ms`, `_bytes`).

## Web app

**[`apps/web/src/main.tsx`](../../apps/web/src/main.tsx)** — `initTelemetry()` and `reportWebVitals()` are called **before** `createRoot(...).render(...)`. Same reason as the Node side: instrumentation needs to be active before the things it instruments run.

**[`apps/web/src/lib/api.ts`](../../apps/web/src/lib/api.ts)** — note what's *not* here. We make a normal `fetch()` call; the SDK injects `traceparent` for us. We didn't have to write a wrapper.

**[`apps/web/src/lib/router.tsx`](../../apps/web/src/lib/router.tsx)** — custom `route.change` spans on `onBeforeNavigate`. Without this, route changes are invisible to traces. With it, every route change is a span you can see in the trace tree.

**[`apps/web/src/components/error-boundary.tsx`](../../apps/web/src/components/error-boundary.tsx)** — React errors caught by the boundary become OTel span events via `span.recordException(err)`, with `span.status = ERROR`. Now JS errors show up in your traces, not just network failures.

## Collector configs

**[`collector/local.yaml`](../../collector/local.yaml)** — single `debug` exporter. Reads "everything that comes in goes to stdout."

**[`collector/sidecar.yaml`](../../collector/sidecar.yaml)** — per-task production sidecar. Key pieces:
- `memory_limiter` — back-pressures receivers if RAM creeps up (so the collector never OOM-kills your task)
- `resourcedetection/ecs` — populates `cloud.*`, `aws.ecs.*` resource attributes
- `attributes/pii_scrub` — deletes `authorization` / `cookie` headers, hashes `user.email`. Centralizing this here means application code doesn't have to remember.
- Three exporters: `awsxray` (traces), `awsemf` (metrics → CloudWatch), `awscloudwatchlogs` (logs)
- The `indexed_attributes` list for `awsxray` tells X-Ray which span attributes to index for fast filtering

**[`collector/gateway.yaml`](../../collector/gateway.yaml)** — public collector for browser traffic. Two notable extras:
- CORS allow list on the receiver (browsers send preflights)
- `tail_sampling` processor — keeps 100% of error traces but only 10% of successful ones. Tail sampling can only happen at a collector (the SDK doesn't know the result of the whole trace yet when it decides to emit each span).

## CDK

**[`infra/cdk/lib/constructs/fargate-with-collector.ts`](../../infra/cdk/lib/constructs/fargate-with-collector.ts)** — the sidecar pattern encoded as an L3 construct. Any service in the future can use it and inherit:

- Sidecar container with the right image, ports, health check
- Task role with `AWSXRayDaemonWriteAccess` + `CloudWatchAgentServerPolicy`
- App container env vars pointing to `localhost:4318`
- Collector config loaded from SSM Parameter Store (so you can change config without rebuilding the image)

**[`infra/cdk/lib/stacks/app-stack.ts`](../../infra/cdk/lib/stacks/app-stack.ts)** — uses the construct twice: once for the API (with its sidecar) and once for the public gateway collector. CloudFront's `/v1/*` behavior routes to the gateway; `/api/*` routes to the API ALB.

---

Next → [04 — Instrumenting your own code](./04-instrumenting.md)
