import request from 'supertest';
import { vi } from 'vitest';
import { createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

vi.hoisted(() => {
  process.env.RATE_LIMIT_ENABLED = 'true';
  process.env.LOGIN_LIMIT_PER_MINUTE = '3';
  process.env.RATE_LIMIT_PER_MINUTE = '40';
});

describe('rate limits', () => {
  let ctx: TestApp;
  let email: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    email = (await createUser(ctx.prisma)).email;
  });
  afterAll(() => ctx.close());

  it('slows down repeated sign-in attempts from one address', async () => {
    const attempt = (password: string) =>
      request(ctx.app.getHttpServer()).post('/api/auth/login').send({ email, password });
    const statuses: number[] = [];
    for (let index = 0; index < 5; index += 1) statuses.push((await attempt('wrong-password')).status);
    expect(statuses).toEqual([401, 401, 401, 429, 429]);
    expect((await attempt(PASSWORD)).status).toBe(429);
  });

  it('limits the overall request rate and tells the client when to come back', async () => {
    const statuses: number[] = [];
    let blocked: request.Response | undefined;
    for (let index = 0; index < 60 && !blocked; index += 1) {
      const response = await request(ctx.app.getHttpServer()).get('/api/health/live');
      statuses.push(response.status);
      if (response.status === 429) blocked = response;
    }
    expect(blocked).toBeDefined();
    expect(blocked?.headers['retry-after']).toBeDefined();
    expect(blocked?.body).toHaveProperty('code');
    expect(statuses.filter((status) => status === 200).length).toBeLessThanOrEqual(40);
  });
});
