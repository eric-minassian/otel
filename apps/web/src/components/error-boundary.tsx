import { trace } from '@opentelemetry/api';
import { recordError } from '@otel-ref/telemetry-web';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    const span = trace.getActiveSpan();
    span?.setAttribute('react.component.stack', info.componentStack ?? '');
    recordError(span, error);
  }

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="rounded border border-red-300 bg-red-50 p-4 text-red-900">
          <h2 className="font-semibold">Something went wrong</h2>
          <p className="text-sm">{this.state.error.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}
