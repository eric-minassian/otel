interface AppEnv {
  apiBaseUrl: string;
  collectorUrl: string;
  serviceVersion: string;
  environment: string;
}

export const env: AppEnv = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '/api',
  collectorUrl: import.meta.env.VITE_OTLP_HTTP_URL ?? 'http://localhost:4318',
  serviceVersion: import.meta.env.VITE_SERVICE_VERSION ?? '0.0.0',
  environment: import.meta.env.VITE_DEPLOYMENT_ENV ?? import.meta.env.MODE,
};
