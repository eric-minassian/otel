import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3001),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().default('postgres://otel:otel@localhost:5432/otel'),
  JWT_SECRET: z.string().default('dev-only-change-me'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  SERVICE_VERSION: z.string().default('0.0.0'),
});

export const config = envSchema.parse(process.env);
export type Config = typeof config;
