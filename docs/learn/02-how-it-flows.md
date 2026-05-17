# 2. How telemetry flows

The end-to-end picture for this repo:

```mermaid
flowchart LR
    B["Browser<br/>(web SDK)"]
    A["Fastify API<br/>(node SDK)"]
    DB[("Postgres")]
    GW["Gateway<br/>collector<br/><i>(Fargate)</i>"]
    SC["Sidecar<br/>collector<br/><i>(per task)</i>"]
    XR[["AWS X-Ray<br/>+ CloudWatch"]]

    B -- "traceparent header" --> A
    A -- "pg query<br/>(auto-instrumented)" --> DB
    B -- "OTLP/HTTP<br/>/v1/traces" --> GW
    A -- "OTLP/HTTP<br/>localhost:4318" --> SC
    GW -- "awsxray / awsemf" --> XR
    SC -- "awsxray / awsemf / awscloudwatchlogs" --> XR
```

Four layers. Each has a single job.

## Layer 1: The SDK (in your app)

The SDK is what your code calls. It:

- Holds the **TracerProvider** / **MeterProvider** / **LoggerProvider** singletons
- Creates spans, records metrics, formats log records
- Buffers them in a **BatchProcessor**
- **Exports** them out of the process (over OTLP, usually)

In Node it's `@opentelemetry/sdk-node`. In the browser it's `@opentelemetry/sdk-trace-web` + `@opentelemetry/sdk-metrics`.

**Auto-instrumentations** are libraries that monkey-patch popular packages (`http`, `fastify`, `pg`, `fetch`) to create spans automatically. Without them you'd be writing `tracer.startSpan(...)` everywhere. With them, you import a package and traces appear for free.

In this repo:
- Node SDK bootstrap: [`packages/telemetry-node/src/sdk.ts`](../../packages/telemetry-node/src/sdk.ts)
- Web SDK bootstrap: [`packages/telemetry-web/src/sdk.ts`](../../packages/telemetry-web/src/sdk.ts)
- Loaded **before app code** so it can patch imports: [`apps/api/src/server.ts`](../../apps/api/src/server.ts) is started with `node --import @otel-ref/telemetry-node/register`

## Layer 2: The wire format (OTLP)

**OTLP** = OpenTelemetry Protocol. It's the standard format SDKs use to ship telemetry. Two transports:

- OTLP/gRPC on port 4317
- OTLP/HTTP on port 4318 (what we use — easier through proxies, browsers can speak it)

You almost never deal with OTLP directly — you just point the SDK exporter at an endpoint and it talks OTLP for you.

## Layer 3: The Collector

The Collector is a Go binary you run alongside (or near) your app. It receives OTLP, runs telemetry through a pipeline of **processors**, and ships it to one or more **exporters** (X-Ray, Prometheus, Honeycomb, Kafka…).

**Why bother?** Three big reasons:

1. **Decouple your app from your backend.** Your code targets `localhost:4318`. The collector handles auth, retries, fan-out, and vendor-specific export formats. Switch from X-Ray to Datadog by changing one collector config — no app deploy.
2. **Cross-cutting concerns in one place.** PII scrubbing, sampling, attribute enrichment, batching — done in the collector means every service gets it for free.
3. **Buffering and resilience.** If the backend is down, the collector retries/queues without back-pressuring your app.

In this repo there are **two deployment patterns**:

- **Sidecar collector** — runs in the same ECS task as the API. App sends to `localhost:4318`. See [`collector/sidecar.yaml`](../../collector/sidecar.yaml). Encoded in CDK as the [`FargateWithCollector`](../../infra/cdk/lib/constructs/fargate-with-collector.ts) construct.
- **Gateway collector** — public Fargate service behind CloudFront for browser traffic (browsers can't reach a sidecar). See [`collector/gateway.yaml`](../../collector/gateway.yaml).

Local dev uses a third config, [`collector/local.yaml`](../../collector/local.yaml), with a debug exporter that prints everything to stdout.

### Anatomy of a collector pipeline

Every pipeline has three sections (plus optional extensions):

```yaml
receivers:    # how telemetry comes in
  otlp: {...}

processors:   # what to do with it
  batch: {...}
  memory_limiter: {...}
  attributes/pii: {...}

exporters:    # where it goes
  awsxray: {...}
  awsemf: {...}

service:
  pipelines:
    traces:  { receivers: [otlp], processors: [batch], exporters: [awsxray] }
    metrics: { receivers: [otlp], processors: [batch], exporters: [awsemf] }
    logs:    { receivers: [otlp], processors: [batch], exporters: [...] }
```

Each signal (traces / metrics / logs) gets its own pipeline. You can have multiple receivers and multiple exporters per pipeline — fan in, fan out.

## Layer 4: The backend

Where it gets stored and queried. In this repo it's AWS-native:
- **Traces** → AWS X-Ray (via the `awsxray` exporter)
- **Metrics** → CloudWatch via EMF (via `awsemf`)
- **Logs** → CloudWatch Logs (via `awscloudwatchlogs`)

But the whole point of OTel is this layer is interchangeable. Swap the exporters in the collector config, and the same SDK code ships to Honeycomb / Grafana Cloud / a self-hosted Tempo+Loki+Prometheus stack.

## What "happens" on a single request

Trace the path of one button click in this repo:

1. User clicks "New order" in the SPA
2. `@opentelemetry/instrumentation-user-interaction` creates a click span
3. TanStack Query's `mutationFn` calls `apiFetch('/api/orders', ...)` ([`apps/web/src/lib/api.ts`](../../apps/web/src/lib/api.ts))
4. `@opentelemetry/instrumentation-fetch` creates a fetch span — child of the click span — and injects `traceparent` into the request headers
5. CloudFront → ALB → Fastify
6. `@opentelemetry/instrumentation-http` reads `traceparent`, creates a server span continuing the same trace
7. `@opentelemetry/instrumentation-fastify` creates a route handler span
8. Our code wraps the work in [`withSpan('orders.service', 'order.checkout', …)`](../../apps/api/src/routes/orders.ts) — that's a child span we created by hand
9. `@opentelemetry/instrumentation-pg` creates a span for the `INSERT INTO orders` query
10. Pino logs the request — `formatters.log` in [`apps/api/src/logger.ts`](../../apps/api/src/logger.ts) reads the active span and stamps `trace_id` / `span_id` onto the log line
11. The Node SDK's `BatchSpanProcessor` flushes the spans over OTLP to the sidecar collector
12. Sidecar collector pipeline: `memory_limiter` → `resourcedetection/ecs` → `attributes/pii_scrub` → `batch` → `awsxray` exporter
13. The browser's `BatchSpanProcessor` flushes its spans to the gateway collector via CloudFront
14. Both halves of the trace land in X-Ray with the **same trace id** — viewable as one timeline

---

Next → [03 — Code walkthrough](./03-walkthrough.md)
