# Learn OpenTelemetry (with this repo as the worked example)

Six short docs. Read in order, or jump to what you need.

1. [Concepts](./01-concepts.md) — what OTel is, the three signals, spans, context, propagation
2. [How telemetry flows](./02-how-it-flows.md) — SDK → collector → backend; why each piece exists
3. [Code walkthrough](./03-walkthrough.md) — tour of the actual files in this repo
4. [Instrumenting your own code](./04-instrumenting.md) — adding custom spans, metrics, attributes
5. [Best practices](./05-best-practices.md) — sampling, semantic conventions, PII, common mistakes
6. [Using the data](./06-using-the-data.md) — AWS console tools, investigation workflows, Logs Insights queries, building dashboards/alarms

If you only read one: [02-how-it-flows.md](./02-how-it-flows.md).
If you only operate it: [06-using-the-data.md](./06-using-the-data.md).
