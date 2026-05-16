import { trace } from '@opentelemetry/api';
import type { LoggerOptions } from 'pino';
import { config } from './config.js';

export const loggerOptions: LoggerOptions = {
  level: config.NODE_ENV === 'production' ? 'info' : 'debug',
  formatters: {
    level: (label) => ({ level: label }),
    log(obj) {
      const span = trace.getActiveSpan();
      if (!span) return obj;
      const ctx = span.spanContext();
      return { ...obj, trace_id: ctx.traceId, span_id: ctx.spanId, trace_flags: ctx.traceFlags };
    },
  },
};
