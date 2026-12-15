import { defineConfig } from '@playwright/test';

const apiPort = 3100;
const database = process.env.PW_DATABASE_URL ?? 'postgresql://lanefold:lanefold@localhost:5432/lanefold';
const redis = process.env.PW_REDIS_URL ?? 'redis://localhost:6379';

export default defineConfig({
  testDir: 'tests/pw',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${apiPort}` },
  projects: [{ name: 'api', testMatch: /.*\.api\.spec\.ts/ }],
  webServer: {
    command:
      'pnpm --filter @lanefold/api build && cd apps/api && ./node_modules/.bin/prisma migrate deploy && ./node_modules/.bin/tsx prisma/seed.ts && node dist/main.js',
    url: `http://127.0.0.1:${apiPort}/api/health/live`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      PORT: String(apiPort),
      DATABASE_URL: database,
      REDIS_URL: redis,
      JWT_SECRET: 'playwright-secret-that-is-long-enough',
      CORS_ORIGINS: 'http://localhost:8080',
    },
  },
});
