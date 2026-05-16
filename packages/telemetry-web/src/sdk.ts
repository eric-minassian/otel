import { type Span, trace } from '@opentelemetry/api';
import { ZoneContextManager } from '@opentelemetry/context-zone';
import {
  CompositePropagator,
  W3CBaggagePropagator,
  W3CTraceContextPropagator,
} from '@opentelemetry/core';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { DocumentLoadInstrumentation } from '@opentelemetry/instrumentation-document-load';
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch';
import { UserInteractionInstrumentation } from '@opentelemetry/instrumentation-user-interaction';
import { XMLHttpRequestInstrumentation } from '@opentelemetry/instrumentation-xml-http-request';
import { B3Propagator } from '@opentelemetry/propagator-b3';
import { Resource } from '@opentelemetry/resources';
import { MeterProvider, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
} from '@opentelemetry/sdk-trace-base';
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import { ATTR_DEPLOYMENT_ENVIRONMENT_NAME } from '@opentelemetry/semantic-conventions/incubating';

export interface WebTelemetryOptions {
  serviceName: string;
  serviceVersion?: string;
  environment?: string;
  collectorUrl: string;
  sampleRatio?: number;
  propagateTraceHeaderCorsUrls?: (string | RegExp)[];
}

let tracerProvider: WebTracerProvider | undefined;
let meterProvider: MeterProvider | undefined;

export function initTelemetry(opts: WebTelemetryOptions): void {
  if (tracerProvider) return;

  const sessionId = ensureSessionId();
  const resource = new Resource({
    [ATTR_SERVICE_NAME]: opts.serviceName,
    [ATTR_SERVICE_VERSION]: opts.serviceVersion ?? '0.0.0',
    [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: opts.environment ?? 'development',
    'session.id': sessionId,
    'browser.user_agent': navigator.userAgent,
    'browser.language': navigator.language,
  });

  tracerProvider = new WebTracerProvider({
    resource,
    sampler: new ParentBasedSampler({
      root: new TraceIdRatioBasedSampler(opts.sampleRatio ?? 1.0),
    }),
    spanProcessors: [
      new BatchSpanProcessor(new OTLPTraceExporter({ url: `${opts.collectorUrl}/v1/traces` }), {
        maxQueueSize: 2048,
        maxExportBatchSize: 512,
        scheduledDelayMillis: 5000,
      }),
    ],
  });

  tracerProvider.register({
    contextManager: new ZoneContextManager(),
    propagator: new CompositePropagator({
      propagators: [
        new W3CTraceContextPropagator(),
        new W3CBaggagePropagator(),
        new B3Propagator(),
      ],
    }),
  });

  meterProvider = new MeterProvider({
    resource,
    readers: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: `${opts.collectorUrl}/v1/metrics` }),
        exportIntervalMillis: 30_000,
      }),
    ],
  });

  registerInstrumentations({
    tracerProvider,
    meterProvider,
    instrumentations: [
      new DocumentLoadInstrumentation(),
      new UserInteractionInstrumentation({
        eventNames: ['click', 'submit'],
      }),
      new FetchInstrumentation({
        propagateTraceHeaderCorsUrls: opts.propagateTraceHeaderCorsUrls ?? [/.*/],
        clearTimingResources: true,
        applyCustomAttributesOnSpan: (span, _request, response) => {
          if (response instanceof Response) {
            span.setAttribute(
              'http.response.size',
              Number(response.headers.get('content-length') ?? 0),
            );
          }
        },
      }),
      new XMLHttpRequestInstrumentation({
        propagateTraceHeaderCorsUrls: opts.propagateTraceHeaderCorsUrls ?? [/.*/],
      }),
    ],
  });

  window.addEventListener('beforeunload', () => {
    void shutdownTelemetry();
  });
}

export async function shutdownTelemetry(): Promise<void> {
  await Promise.all([tracerProvider?.shutdown(), meterProvider?.shutdown()]);
  tracerProvider = undefined;
  meterProvider = undefined;
}

export function getActiveSpan(): Span | undefined {
  return trace.getActiveSpan();
}

function ensureSessionId(): string {
  const key = 'otel.session.id';
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const id = crypto.randomUUID();
  sessionStorage.setItem(key, id);
  return id;
}
