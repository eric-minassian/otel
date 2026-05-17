# 1. Concepts

## What OpenTelemetry actually is

**OpenTelemetry (OTel)** is two things glued together:

1. **A specification** — a vendor-neutral standard for what telemetry looks like (a "span" has these fields, a "metric" looks like this, here's how trace context propagates over HTTP, etc.).
2. **A set of implementations** — SDKs for every major language, plus a binary called the **Collector** that receives/processes/forwards telemetry.

You write code against the OTel API. You configure where it goes. You can swap the backend (X-Ray, Jaeger, Honeycomb, Datadog, Grafana Cloud, …) without touching application code. That's the whole pitch.

## The three signals

| Signal | What it answers | Example in this repo |
|---|---|---|
| **Traces** | "What happened during this request, end-to-end, and how long did each step take?" | Browser fetch → Fastify handler → SQL query, all linked as one trace |
| **Metrics** | "How is the system behaving in aggregate over time?" | `orders.created.total` counter, `web_vitals.lcp` histogram |
| **Logs** | "What did the program write down at this point?" | Pino log lines, automatically tagged with `trace_id` |

Each signal is independently useful, but the magic happens when they're **correlated** — every log line in our API carries the `trace_id` of the request it belongs to, so you can pivot from a log to the full trace and vice versa.

## Spans (the atom of tracing)

A **span** = one unit of work with a start time, end time, name, attributes (key-value pairs), and a status (OK / error).

Spans nest into a tree. The root span is the whole request; child spans are sub-operations (DB query, downstream HTTP call, cache lookup).

A **trace** is just the collection of all spans that share the same **trace ID** — usually one trace per user request, spanning many services.

```mermaid
graph TD
    A["GET /orders<br/><i>web — root span</i>"] --> B["HTTP GET /api/orders<br/><i>browser fetch</i>"]
    B --> C["GET /orders<br/><i>fastify server</i>"]
    C --> D["orders.list<br/><i>custom span</i>"]
    C --> E["pg.query SELECT…<br/><i>auto-instrumented</i>"]
    C --> F["pg.query SELECT count(*)…"]
```

All five spans share `trace_id: abc123` and form one tree.

## Context and propagation

**Context** is "what trace/span am I currently inside?" It's stored in:

- Async-local storage on the server (Node `AsyncLocalStorage` under the hood)
- Zone.js on the browser (via `ZoneContextManager`)

When one service calls another, the active span's IDs are serialized into an HTTP header — the W3C standard `traceparent`:

```
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
              │  │                                │                │
              │  trace id (32 hex)                span id (16 hex)  flags
              version
```

The receiving service parses this header, **continues the same trace**, and creates a child span. That's how a single trace stitches together across services, languages, and process boundaries.

You don't write this by hand — instrumentation libraries do it. The `@opentelemetry/instrumentation-fetch` library injects `traceparent` on outgoing browser fetches; `@opentelemetry/instrumentation-http` reads it on the incoming server side.

## Resource attributes vs span attributes

- **Resource attributes** describe **the process emitting telemetry** — `service.name=api`, `service.version=1.2.3`, `cloud.region=us-east-1`. Same for every span the process emits.
- **Span attributes** describe **the specific operation** — `http.method=POST`, `db.statement=SELECT...`, `user.id=abc`. Different per span.

In this repo: resource attributes are set once in [`packages/telemetry-node/src/sdk.ts`](../../packages/telemetry-node/src/sdk.ts); span attributes are added inline (e.g. `span.setAttribute('order.id', created.id)` in [`apps/api/src/routes/orders.ts`](../../apps/api/src/routes/orders.ts)).

## Semantic conventions

OTel publishes a list of **standard attribute names** for common things — `http.request.method`, `db.system`, `messaging.destination.name`, etc. Using these means dashboards and tools work out of the box.

We import them from `@opentelemetry/semantic-conventions`:

```ts
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
```

Use semantic conventions for anything OTel has defined; invent your own (`order.id`, `user.id`) for domain-specific things.

---

Next → [02 — How telemetry flows](./02-how-it-flows.md)
