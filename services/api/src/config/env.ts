import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['local', 'test', 'staging', 'production']).default('local'),
  DB_DRIVER: z.enum(['pglite', 'postgres']).default('pglite'),
  PGLITE_DATA_DIR: z.string().default('./data/fincore-pgdata'),
  DATABASE_URL: z.string().default('postgresql://fincore_app:CHANGE_ME_LOCAL_ONLY@localhost:5432/fincore_db'),
  REDIS_MODE: z.enum(['memory', 'redis']).default('memory'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  JWT_ACCESS_SECRET: z.string().min(16).default('fincore-local-dev-access-secret-key-2026'),
  JWT_REFRESH_SECRET: z.string().min(16).default('fincore-local-dev-refresh-secret-key-2026'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(604800),
  REAUTH_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  PAYMENT_PROVIDER_MODE: z.enum(['sandbox']).default('sandbox'),
  WEBHOOK_SIGNING_SECRET: z.string().min(12).default('fincore-sandbox-webhook-hmac-secret'),
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().positive().default(300),
  ANALYTICS_SERVICE_URL: z.string().url().default('http://127.0.0.1:8000'),
  ANALYTICS_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  ANALYTICS_INTERNAL_TOKEN: z.string().default('fincore-internal-analytics-token'),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(overrides: Partial<Record<string, string>> = {}): AppConfig {
  const parsed = EnvSchema.parse({ ...process.env, ...overrides });
  if (parsed.APP_ENV === 'production' || parsed.APP_ENV === 'staging') {
    if (
      parsed.JWT_ACCESS_SECRET.includes('local-dev') ||
      parsed.JWT_ACCESS_SECRET.includes('CHANGE_ME') ||
      parsed.WEBHOOK_SIGNING_SECRET.includes('CHANGE_ME')
    ) {
      throw new Error('Insecure placeholder secrets are forbidden in staging or production environments.');
    }
  }
  return parsed;
}

export const config = loadConfig();
