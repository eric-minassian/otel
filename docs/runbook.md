# Runbook

## Find a specific user's recent traces

X-Ray console → Traces → filter expression:

```
annotation.user.id = "<uuid>"
```

(`user.id` is added to the X-Ray indexed attributes list in `collector/sidecar.yaml`.)

## Pull logs correlated to a trace

CloudWatch Logs Insights, log group `/otel-ref/logs`:

```
fields @timestamp, msg, level, trace_id, span_id, @message
| filter trace_id = "1-65a4..."
| sort @timestamp asc
```

## Find slow checkouts

X-Ray service map → click `api` node → filter:

```
span_name = "order.checkout" AND responsetime > 1
```

Or query the `checkout.duration` histogram in CloudWatch Metrics under namespace `OtelRef`.

## Web Vitals dashboard

CloudWatch dashboard `otel-ref-Prod`, widget "Web vitals — LCP p75". Metric is `OtelRef/Web::web_vitals.lcp` dimensioned by `page`.

## Trace not appearing in X-Ray

1. Confirm sidecar is healthy: ECS console → task → `collector` container health
2. Tail sidecar logs: `aws logs tail /aws/ecs/otel-ref-Prod-App-Api/otel-collector`
3. Look for `ResourceExhausted` (memory_limiter) or `Throttled` (X-Ray API)
4. Confirm IAM: task role needs `AWSXRayDaemonWriteAccess`
5. For browser traces, also check the gateway collector logs

## Rotate the collector config

Configs are read from SSM Parameter Store on container start:

```bash
aws ssm put-parameter --name /otel-ref/Prod/collector/sidecar \
  --value "$(cat collector/sidecar.yaml)" --overwrite --type SecureString
aws ecs update-service --cluster <cluster> --service Api --force-new-deployment
```

## Disable sampling temporarily (incident debugging)

Set `OTEL_SAMPLE_RATIO=1.0` on the API task and force-deploy. Reset after the incident — full-rate sampling under prod load will exhaust the X-Ray quota.
