import { ValueType, metrics } from '@opentelemetry/api';
import { onCLS, onFCP, onINP, onLCP, onTTFB } from 'web-vitals';

export function reportWebVitals(): void {
  const meter = metrics.getMeter('web-vitals');

  const histograms = {
    CLS: meter.createHistogram('web_vitals.cls', {
      description: 'Cumulative Layout Shift',
      valueType: ValueType.DOUBLE,
    }),
    LCP: meter.createHistogram('web_vitals.lcp', {
      description: 'Largest Contentful Paint',
      unit: 'ms',
      valueType: ValueType.DOUBLE,
    }),
    INP: meter.createHistogram('web_vitals.inp', {
      description: 'Interaction to Next Paint',
      unit: 'ms',
      valueType: ValueType.DOUBLE,
    }),
    FCP: meter.createHistogram('web_vitals.fcp', {
      description: 'First Contentful Paint',
      unit: 'ms',
      valueType: ValueType.DOUBLE,
    }),
    TTFB: meter.createHistogram('web_vitals.ttfb', {
      description: 'Time to First Byte',
      unit: 'ms',
      valueType: ValueType.DOUBLE,
    }),
  } as const;

  const record = (name: keyof typeof histograms, value: number, rating: string, id: string) => {
    histograms[name].record(value, {
      'web_vitals.rating': rating,
      'web_vitals.id': id,
      page: location.pathname,
    });
  };

  onCLS((m) => record('CLS', m.value, m.rating, m.id));
  onLCP((m) => record('LCP', m.value, m.rating, m.id));
  onINP((m) => record('INP', m.value, m.rating, m.id));
  onFCP((m) => record('FCP', m.value, m.rating, m.id));
  onTTFB((m) => record('TTFB', m.value, m.rating, m.id));
}
