# OpenTelemetry Reference: React + Fastify on AWS

End-to-end reference for an enterprise OpenTelemetry setup. **Browser → API → Postgres** with trace context propagated all the way through, deployed to AWS using `aws-otel-collector` and exporting to X-Ray + CloudWatch.

```
[ React (Vite) ]
   │  OTLP/HTTP (W3C traceparent)
   ▼
[ CloudFront ]──/v1/*──▶[ Fargate: gateway collector ]──▶ X-Ray / CloudWatch
   │
   └──/api/* ──▶[ ALB ]──▶[ Fargate task ]
                              ├── app: Fastify (auto-instrumented)
                              └── sidecar: aws-otel-collector ──▶ X-Ray / CloudWatch
                                    │
                              [ RDS Postgres ] (instrumented via pg)
```

## Layout

| Path | Purpose |
| --- | --- |
| `apps/web` | React + Vite SPA with TanStack Query/Router and browser OTel SDK |
| `apps/api` | Fastify API, auto-instrumented (http, fastify, pg, pino) |
| `packages/telemetry-web` | Browser SDK bootstrap + Web Vitals |
| `packages/telemetry-node` | Node SDK bootstrap (X-Ray IDs, OTLP exporters) |
| `packages/shared` | Zod schemas shared by web + api |
| `collector/` | sidecar.yaml (per-task), gateway.yaml (browser ingest), local.yaml (dev) |
| `infra/cdk` | AWS CDK — `FoundationStack` (VPC/RDS/Cognito) + `AppStack` (Fargate/CloudFront) |
| `infra/docker-compose.yml` | Local Postgres + collector |
| `docs/` | Architecture, runbook |

## Quick start (local)

```bash
pnpm install
pnpm dev:infra          # Postgres + local collector in docker
pnpm --filter @otel-ref/api dev
pnpm --filter @otel-ref/web dev
```

Open http://localhost:5173. Watch the collector terminal — every interaction shows up as spans.

## Quick start (AWS)

```bash
cd infra/cdk
# Upload collector configs to SSM (one-time per env):
aws ssm put-parameter --name /otel-ref/Dev/collector/sidecar --type SecureString \
  --value "$(cat ../../collector/sidecar.yaml)"
aws ssm put-parameter --name /otel-ref/Dev/collector/gateway --type SecureString \
  --value "$(cat ../../collector/gateway.yaml)"

pnpm cdk deploy --all -c stage=dev
```

## What this repo demonstrates

See [`docs/architecture.md`](docs/architecture.md) for the full list. Highlights:

- W3C trace context: browser fetch → Fastify → pg, one trace
- X-Ray-compatible trace IDs via `AWSXRayIdGenerator` and `AWSXRayPropagator`
- Pino logs auto-correlated with `trace_id`/`span_id`
- aws-otel-collector sidecar per task + gateway service for browser traffic
- PII scrubbing + tail sampling in the collector
- Resource detectors (ECS, container, host, OS, process)
- Business metrics (`orders.created.total`, `checkout.duration`)
- Web Vitals (CLS/LCP/INP/FCP/TTFB) as OTel metrics
- Error correlation: `span.recordException` from React error boundary
- Graceful SDK shutdown to flush queued spans
