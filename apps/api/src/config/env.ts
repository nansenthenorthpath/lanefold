import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  JWT_SECRET: z.string().min(16, 'must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('12h'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  APP_URL: z.string().default('http://localhost:5173'),
  MAIL_FROM: z.string().default('Lanefold <no-reply@lanefold.local>'),
  UPLOAD_DIR: z.string().default('./uploads'),
  RATE_LIMIT_ENABLED: z.enum(['true', 'false']).default('true'),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(600),
  LOGIN_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
  REGISTER_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(5),
  MAIL_PREVIEW: z.enum(['true', 'false']).default('false'),
  BODY_LIMIT: z.string().default('256kb'),
  LOG_REQUESTS: z.enum(['true', 'false']).default('true'),
  DEMO_MODE: z.enum(['true', 'false']).default('false'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:8080'),
});

export type Env = z.infer<typeof envSchema> & { corsOrigins: string[] };

export function parseEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const corsOrigins = result.data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return { ...result.data, corsOrigins };
}
