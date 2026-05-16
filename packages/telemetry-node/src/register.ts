import { initTelemetry } from './sdk.js';

initTelemetry({
  serviceName: process.env.OTEL_SERVICE_NAME ?? 'unknown-service',
  serviceVersion: process.env.SERVICE_VERSION,
  environment: process.env.DEPLOYMENT_ENV ?? process.env.NODE_ENV,
  collectorUrl: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
  sampleRatio: process.env.OTEL_SAMPLE_RATIO ? Number(process.env.OTEL_SAMPLE_RATIO) : undefined,
  debug: process.env.OTEL_DEBUG === '1',
});
