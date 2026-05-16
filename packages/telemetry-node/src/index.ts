import { type Attributes, type Span, SpanStatusCode, metrics, trace } from '@opentelemetry/api';

export { initTelemetry, shutdownTelemetry } from './sdk.js';

export function getTracer(name: string, version?: string) {
  return trace.getTracer(name, version);
}

export function getMeter(name: string, version?: string) {
  return metrics.getMeter(name, version);
}

export async function withSpan<T>(
  tracerName: string,
  spanName: string,
  attributes: Attributes,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const tracer = getTracer(tracerName);
  return tracer.startActiveSpan(spanName, { attributes }, async (span) => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      recordError(span, err);
      throw err;
    } finally {
      span.end();
    }
  });
}

export function recordError(span: Span, err: unknown): void {
  const error = err instanceof Error ? err : new Error(String(err));
  span.recordException(error);
  span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
}
