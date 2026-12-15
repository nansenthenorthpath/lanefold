import { BullModule, getQueueToken, Processor, WorkerHost } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import request from 'supertest';
import { inject } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { ShutdownState } from '../src/common/shutdown-state';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, TestApp } from './support/app';

const probe = { started: false, finished: false };

@Processor('drain-probe')
class ProbeProcessor extends WorkerHost {
  async process(): Promise<void> {
    probe.started = true;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    probe.finished = true;
  }
}

@Module({ imports: [BullModule.registerQueue({ name: 'drain-probe' })], providers: [ProbeProcessor] })
class ProbeModule {}

describe('production hardening', () => {
  describe('with the defaults of a test run', () => {
    let ctx: TestApp;

    beforeAll(async () => {
      ctx = await createTestApp();
    });
    afterAll(() => ctx.close());

    const api = () => request(ctx.app.getHttpServer());

    it('sets security headers, hides the framework and echoes the request id', async () => {
      const response = await api().get('/api/health/live').set('X-Request-Id', 'trace-42').expect(200);
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-frame-options']).toBeDefined();
      expect(response.headers['strict-transport-security']).toBeDefined();
      expect(response.headers['x-powered-by']).toBeUndefined();
      expect(response.headers['x-request-id']).toBe('trace-42');
      const generated = await api().get('/api/health/live').expect(200);
      expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('rejects a request body above the limit with 413', async () => {
      const response = await api()
        .post('/api/auth/login')
        .send({ email: 'a@b.test', password: 'x'.repeat(300 * 1024) });
      expect(response.status).toBe(413);
    });

    it('reports readiness of Postgres and Redis and turns unready while draining', async () => {
      const ready = await api().get('/api/health/ready').expect(200);
      expect(ready.body).toEqual({ status: 'ok', database: 'up', redis: 'up' });
      ctx.app.get(ShutdownState).begin();
      const draining = await api().get('/api/health/ready').expect(503);
      expect(draining.body.status).toBe('draining');
      await api().get('/api/health/live').expect(200);
    });
  });

  describe('shutdown', () => {
    it('lets a running background job finish before the application closes', async () => {
      const databaseUrl = inject('databaseUrl');
      process.env.DATABASE_URL = databaseUrl;
      process.env.REDIS_URL = inject('redisUrl');
      const moduleRef = await Test.createTestingModule({ imports: [AppModule, ProbeModule] })
        .overrideProvider(PrismaService)
        .useFactory({ factory: () => new PrismaService(databaseUrl) })
        .compile();
      const app = moduleRef.createNestApplication();
      configureApp(app);
      await app.init();
      const queue = app.get<Queue>(getQueueToken('drain-probe'));
      await queue.add('slow', {});
      const deadline = Date.now() + 10_000;
      while (!probe.started && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
      expect(probe.started).toBe(true);
      expect(probe.finished).toBe(false);

      await app.close();
      expect(probe.finished).toBe(true);
    });
  });
});
