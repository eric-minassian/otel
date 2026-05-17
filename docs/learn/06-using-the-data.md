# 6. Using the data — querying, investigating, improving

Collecting telemetry is the easy half. The hard half is using it to answer real questions. This doc walks through the AWS tools and the workflows that turn data into action.

## Map of where things land

```mermaid
flowchart TD
    SDK["SDK in app"] -- OTLP --> COL["Collector"]
    COL -- "awsxray" --> XR["X-Ray<br/>(traces)"]
    COL -- "awsemf" --> CM["CloudWatch Metrics<br/>(OtelRef, OtelRef/Web)"]
    COL -- "awscloudwatchlogs" --> CL["CloudWatch Logs<br/>(/otel-ref/logs)"]
    XR --> SL["ServiceLens<br/>(service map)"]
    XR -.glue.-> CL
    CM --> DB1["CloudWatch Dashboards<br/>(otel-ref-Dev)"]
    XR --> DB1
    CM --> AL["CloudWatch Alarms<br/>(Api5xxAlarm)"]
```

| Tool | Console URL fragment | What it's for |
|---|---|---|
| **X-Ray Traces** | `cloudwatch/home#xray:traces/query` | Per-request timelines, find specific slow/error traces |
| **ServiceLens** | `cloudwatch/home#servicelens:service-map` | System-wide view: nodes (services) + edges (calls), with latency/error overlays |
| **CloudWatch Metrics** | `cloudwatch/home#metricsV2:graph=~()` | Time-series of counters/histograms (namespace `OtelRef`, `OtelRef/Web`) |
| **Logs Insights** | `cloudwatch/home#logsV2:logs-insights` | Structured queries against `/otel-ref/logs` |
| **Dashboards** | `cloudwatch/home#dashboards:` | Pre-built combined views — `otel-ref-Dev` / `otel-ref-Prod` |
| **Alarms** | `cloudwatch/home#alarmsV2:` | Threshold-based pages |

The dashboard and alarm are defined in [`infra/cdk/lib/stacks/app-stack.ts`](../../infra/cdk/lib/stacks/app-stack.ts).

## Investigation workflows

These are the common shapes of investigation. Pick the one that matches your situation.

### Workflow A — "A user reports the app is slow"

```mermaid
flowchart LR
    U["User report:<br/>'orders page is slow'"] --> SL["ServiceLens map"]
    SL -- "find red/slow node" --> XR["X-Ray traces<br/>filter: responsetime > 1"]
    XR -- "click slow trace" --> TR["Trace timeline"]
    TR -- "copy trace_id" --> LI["Logs Insights<br/>filter trace_id"]
    LI --> ROOT["Root cause"]
```

1. **ServiceLens → Service Map** — spot the slow node (latency rendered as fill color)
2. Click the node → "View traces" — opens X-Ray pre-filtered to that service
3. Add filter expression to find the slow ones:
   ```
   responsetime > 1
   ```
4. Click a slow trace → see the timeline. The longest bar is the culprit (often a DB query, sometimes a downstream HTTP call)
5. Copy the `trace_id` from the trace URL
6. In Logs Insights, query `/otel-ref/logs` for everything that happened during that trace:
   ```
   fields @timestamp, level, msg, trace_id, span_id, @message
   | filter trace_id = "1-65a4abcd-1234..."
   | sort @timestamp asc
   ```
7. The log line at the moment of the slow span usually tells you what was happening (slow N+1 query, retry storm, lock wait, etc.)

### Workflow B — "5xx spike alarm just fired"

```mermaid
flowchart LR
    AL["Alarm: Api5xxAlarm"] --> M["CloudWatch Metrics<br/>5xx by route"]
    M -- "find offending route" --> XR["X-Ray<br/>filter: error AND http.route"]
    XR -- "pick one" --> T["Trace timeline<br/>+ span events"]
    T --> EX["Exception event<br/>has stack trace"]
```

1. Click the alarm → see which time window
2. CloudWatch Metrics: `OtelRef::http.server.request.duration` with `Sum` of count, broken down by `http.route` → find which route is failing
3. X-Ray filter:
   ```
   error = true AND http.route = "/orders"
   ```
4. Open a trace → look for spans with red status. Click the span → "Events" tab shows the `exception` event with the stack trace (that's `span.recordException(err)` from [our error handler](../../apps/api/src/server.ts))
5. The corresponding log line is in `/otel-ref/logs` with the same `trace_id`

### Workflow C — "Find performance regressions over time"

1. CloudWatch Metrics → namespace `OtelRef` → metric `http.server.request.duration`
2. Statistic: `p95` or `p99`, period: 5 min, range: last 7 days
3. Add second metric: same thing for the prior week (use "Add math expression" → `m1 / m2` for ratio)
4. Any route that jumped: pivot to ServiceLens for that time window → look for new downstream calls or slower DB queries

### Workflow D — "Find which user is hitting an endpoint hardest"

Counter-intuitively, **don't** use metrics for this — `user.id` is high cardinality. Use traces:

X-Ray filter:
```
http.route = "/reports/heavy"
```
Then look at the `user.id` attribute column. X-Ray indexes user.id because we listed it in `indexed_attributes` in [`collector/sidecar.yaml`](../../collector/sidecar.yaml).

To get aggregate counts, use Logs Insights instead:
```
fields user_id
| filter @logStream like /api/ and msg = "request completed"
| stats count(*) by user_id
| sort count(*) desc
| limit 20
```

### Workflow E — "Browser is slow, but the API metrics look fine"

The slow piece isn't on the server. Three places to check:

1. **CloudFront cache hit ratio** → CloudWatch → CloudFront metrics
2. **Web Vitals** → namespace `OtelRef/Web` → `web_vitals.lcp` p75 per `page` dimension. If LCP is high but TTFB is low, the slowdown is rendering, not network
3. **Browser traces** → X-Ray with `service.name = "web"` filter → find slow `document-load` or slow `fetch` spans (fetch span duration includes network + server, so subtract server duration from the linked API trace to isolate network time)

## Useful Logs Insights queries

Save these in CloudWatch → Logs Insights → Queries. All target `/otel-ref/logs`.

### Errors in the last hour

```
fields @timestamp, msg, trace_id, err.message, err.stack
| filter level = "error"
| sort @timestamp desc
| limit 50
```

### Slow requests with their trace

```
fields @timestamp, msg, trace_id, responseTime
| filter msg = "request completed" and responseTime > 1000
| sort responseTime desc
| limit 20
```

### Top routes by request count

```
fields req.url
| filter msg = "request completed"
| stats count(*) by req.url
| sort count(*) desc
```

### Was a specific trace successful?

```
fields @timestamp, level, msg, span_id
| filter trace_id = "REPLACE_ME"
| sort @timestamp asc
```

## Finding areas for improvement

Telemetry isn't just for incidents. Here's how to mine it for proactive wins.

### Find your slowest endpoints

CloudWatch Metrics:
- `OtelRef::http.server.request.duration` — group by `http.route`, statistic `p99`
- Sort descending — top of the list is your priority

Then in X-Ray, pull a few traces of the slow endpoint and look at the span breakdown. Usually one of three:
- **One slow DB query** → add an index, rewrite, cache
- **Many small DB queries (N+1)** → batch or join
- **External HTTP call** → cache, parallelize, or move out of the request path

### Find your noisiest tables

Auto-instrumented pg spans have `db.statement`. X-Ray filter:
```
db.system = "postgresql"
```
Then sort by count by `db.statement` template. Top queries are your hot path.

### Find unused endpoints

Logs Insights:
```
fields req.url
| filter msg = "request completed"
| stats count(*) as hits by req.url
| sort hits asc
```
Routes with near-zero hits over 30 days are candidates for removal.

### Find browser pages with poor Web Vitals

CloudWatch Metrics → `OtelRef/Web::web_vitals.lcp` → group by `page` dimension → statistic `p75`. Any page above 2.5 seconds needs work; above 4 seconds is "poor."

### Find user-visible errors the backend doesn't see

X-Ray filter:
```
service.name = "web" AND error = true
```
Browser-side errors (JS exceptions, failed fetches that the server never saw because they timed out / never reached) only appear in the browser traces — collected by [our `ErrorBoundary`](../../apps/web/src/components/error-boundary.tsx).

### Find request-to-DB time amplification

In any trace, compare the `GET /orders` server span duration to the sum of pg span durations. If pg is ~95% of the request time, your DB is the bottleneck. If it's only 30%, time is being spent in code (JSON serialization, validation, in-memory computation).

## Building a meaningful dashboard

The dashboard in [`app-stack.ts`](../../infra/cdk/lib/stacks/app-stack.ts) is a starter. For a real production dashboard, four sections:

1. **RED metrics per service** — **R**ate (req/s), **E**rrors (5xx %), **D**uration (p50/p95/p99). One row per service.
2. **Business metrics** — counters that map to revenue/usage: `orders.created.total`, `signups.total`. If these go to zero, something is broken even if no errors fire.
3. **Saturation** — RDS connections used, ECS CPU/mem, ALB target queue. Predictive: tells you when you'll run out of headroom.
4. **User experience** — Web Vitals p75 per route, browser error rate.

Anti-pattern dashboards: 40 graphs of every metric. You won't look. Three graphs you trust beat 30 you skim.

## Setting up actionable alarms

CDK example for a p99 latency alarm:

```ts
new cw.Alarm(this, 'OrdersP99Alarm', {
  metric: new cw.Metric({
    namespace: 'OtelRef',
    metricName: 'http.server.request.duration',
    dimensionsMap: { 'service.name': 'api', 'http.route': '/orders' },
    statistic: 'p99',
    period: cdk.Duration.minutes(5),
  }),
  threshold: 1000, // 1 second
  evaluationPeriods: 3,
  comparisonOperator: cw.ComparisonOperator.GREATER_THAN_THRESHOLD,
});
```

Alarm checklist:
- **Threshold from a baseline, not a guess** — query the metric for the last 30 days, alarm at p99 * 1.5
- **3+ evaluation periods** — one bad minute shouldn't page
- **One alarm per symptom**, not per cause — "checkout failure rate > 1%" pages, not "redis latency > 50ms"
- **Wire to SNS → PagerDuty/Slack**, not just email

## When AWS-native isn't enough

You'll hit limits:
- **X-Ray's 1-day retention** — long-term forensics need an OTLP exporter to a third-party (Honeycomb / Tempo) or S3 export
- **Trace search is keyword-based** — for complex queries (joins across attributes), tools like Honeycomb or Grafana Tempo + TraceQL beat X-Ray
- **Metrics granularity** — CloudWatch is 1-minute minimum; for tighter SLOs use AMP (Amazon Managed Prometheus)

Because we run a Collector, switching is a config change — see `exporters:` in [`collector/sidecar.yaml`](../../collector/sidecar.yaml). Add an OTLP exporter pointing at the new backend, leave the awsxray exporter in place during migration, then remove it.

---

← [Back to index](./README.md)
