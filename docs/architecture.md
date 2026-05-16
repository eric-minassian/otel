# Architecture

## Trace flow

```mermaid
sequenceDiagram
    autonumber
    participant U as User (browser)
    participant W as React SPA
    participant CF as CloudFront
    participant G as Gateway collector (Fargate)
    participant ALB as ALB
    participant A as Fastify API
    participant SC as Sidecar collector
    participant DB as Postgres
    participant X as AWS X-Ray / CloudWatch

    U->>W: page load
    W->>W: document-load span
    W->>CF: GET /api/orders\ntraceparent: 00-<trace>-<span>-01
    CF->>ALB: forward /api/*
    ALB->>A: HTTP
    A->>A: fastify span (child)
    A->>DB: SELECT
    A->>SC: OTLP/HTTP (pg + http + fastify spans)
    SC->>X: awsxray exporter
    A-->>W: 200
    W->>CF: POST /v1/traces (browser SDK)
    CF->>G: /v1/*
    G->>X: awsxray exporter
    Note over X: single trace id links\nbrowser + server spans
```

## Components

### Browser (`apps/web` + `packages/telemetry-web`)

- `WebTracerProvider` with `BatchSpanProcessor` → OTLP/HTTP
- Auto-instrumentations: `document-load`, `fetch`, `xml-http-request`, `user-interaction`
- Propagators: W3C TraceContext + B3 + W3C Baggage
- `ZoneContextManager` so spans survive async boundaries
- Sampled with `ParentBased(TraceIdRatioBased(0.1))` in prod
- `web-vitals` → OTel histograms (`web_vitals.lcp`, etc.)
- Route-change spans from TanStack Router `onBeforeNavigate`
- Errors recorded on the active span via `React ErrorBoundary`

### API (`apps/api` + `packages/telemetry-node`)

- `NodeSDK` loaded via `--import @otel-ref/telemetry-node/register` so it wraps imports
- `getNodeAutoInstrumentations()` covers `http`, `fastify`, `pg`, `aws-sdk`, `pino`
- `AWSXRayIdGenerator` makes trace IDs X-Ray compatible
- `AWSXRayPropagator` joined with W3C (incoming requests from the browser carry `traceparent`)
- Resource detectors: `awsEcsDetector`, `containerDetector`, `envDetector`, `processDetector`, `hostDetector`, `osDetector`
- Pino logger augments every record with `trace_id`/`span_id`/`trace_flags`
- Domain spans wrapped via `withSpan('orders.service', 'order.checkout', ...)`
- Business metrics: `orders.created.total`, `checkout.duration`, `report.duration`
- Graceful shutdown on `SIGTERM`/`SIGINT` flushes batched exporters

### Collector

Two configs in `collector/`:

- **`sidecar.yaml`** runs next to each API task. OTLP/gRPC + HTTP on localhost. Exports traces → `awsxray`, metrics → `awsemf`, logs → `awscloudwatchlogs`. Scrubs `authorization`, `cookie`, hashes `user.email`.
- **`gateway.yaml`** runs as a public Fargate service behind CloudFront `/v1/*`. Accepts CORS OTLP from the browser. Tail sampling: keep all error traces + 10% baseline.

### Infrastructure (`infra/cdk`)

Two stacks (per the CDK skill — rate-of-change split):

- **`FoundationStack`** — VPC (3 subnet tiers), RDS Postgres (KMS encrypted, multi-AZ in prod), Cognito user pool. Termination-protected in prod.
- **`AppStack`** — Two Fargate services (API + gateway collector), CloudFront distribution with three behaviors (`/`, `/api/*`, `/v1/*`), S3 SPA bucket with OAC, CloudWatch dashboard, ALB 5xx alarm.

The `FargateWithCollector` L3 construct codifies the sidecar pattern so any future service can reuse it.

## Key OTel decisions

| Concern | Choice | Why |
| --- | --- | --- |
| ID generation | `AWSXRayIdGenerator` | X-Ray rejects non-conformant IDs |
| Propagation | W3C TraceContext + Baggage + B3 + X-Ray | Maximize interop |
| Sampling | ParentBased(TraceIdRatio) head + tail sampling at gateway | Cheap dev, smart prod |
| Browser → collector | Public Fargate gateway behind CloudFront | Sidecars are not reachable from browsers |
| Logs correlation | `pino` `formatters.log` reads active span | One line of config, every log carries trace IDs |
| PII | Collector `attributes` processor | Centralized — apps don't need to know |
