import { defineConfig } from '@playwright/test';

const apiPort = Number(process.env.PW_API_PORT ?? 3100);
const webPort = Number(process.env.PW_WEB_PORT ?? 5174);
const database = process.env.PW_DATABASE_URL ?? 'postgresql://lanefold:lanefold@localhost:5432/lanefold';
const redis = process.env.PW_REDIS_URL ?? 'redis://localhost:6379/5';

export default defineConfig({
  testDir: 'tests/pw',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${apiPort}` },
  projects: [
    { name: 'api', testMatch: /.*\.api\.spec\.ts/ },
    {
      name: 'desktop',
      testMatch: /.*\.ui\.spec\.ts/,
      use: { baseURL: `http://127.0.0.1:${webPort}`, viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      testMatch: /.*\.ui\.spec\.ts/,
      use: {
        baseURL: `http://127.0.0.1:${webPort}`,
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: [
    {
      command:
        'pnpm --filter @lanefold/api build && cd apps/api && ./node_modules/.bin/prisma migrate deploy && ./node_modules/.bin/tsx prisma/seed.ts && node dist/main.js',
      url: `http://127.0.0.1:${apiPort}/api/health/live`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: {
        PORT: String(apiPort),
        EMBEDDED_WORKER: 'true',
        DEMO_MODE: 'true',
        RATE_LIMIT_ENABLED: 'false',
        LOG_REQUESTS: 'false',
        DATABASE_URL: database,
        REDIS_URL: redis,
        JWT_SECRET: 'playwright-secret-that-is-long-enough',
        CORS_ORIGINS: 'http://localhost:8080',
        MAIL_PREVIEW: 'true',
        APP_URL: `http://127.0.0.1:${webPort}`,
      },
    },
    {
      command: `pnpm --filter @lanefold/web exec vite --port ${webPort} --strictPort --bypass-lock --host 127.0.0.1`,
      url: `http://127.0.0.1:${webPort}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { API_PROXY: `http://127.0.0.1:${apiPort}` },
    },
  ],
});
