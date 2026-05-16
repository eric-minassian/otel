import { ValueType } from '@opentelemetry/api';
import { getMeter } from '@otel-ref/telemetry-node';

const meter = getMeter('otel-ref.api');

export const ordersCreated = meter.createCounter('orders.created.total', {
  description: 'Number of orders created',
});

export const checkoutDuration = meter.createHistogram('checkout.duration', {
  description: 'End-to-end checkout duration',
  unit: 'ms',
  valueType: ValueType.DOUBLE,
});

export const reportDuration = meter.createHistogram('report.duration', {
  description: 'Time to generate the heavy report',
  unit: 'ms',
  valueType: ValueType.DOUBLE,
});
