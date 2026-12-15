import request from 'supertest';
import { vi } from 'vitest';
import { createTestApp, TestApp } from './support/app';

vi.hoisted(() => {
  process.env.RATE_LIMIT_ENABLED = 'true';
  process.env.REGISTER_LIMIT_PER_MINUTE = '3';
  process.env.LOGIN_LIMIT_PER_MINUTE = '3';
  process.env.RATE_LIMIT_PER_MINUTE = '500';
});

describe('registration rate limits', () => {
  let ctx: TestApp;
  const send = vi.fn(async () => undefined);
  const post = (path: string, body: Record<string, unknown>) => request(ctx.app.getHttpServer()).post(path).send(body);

  beforeAll(async () => {
    ctx = await createTestApp([], { mail: { send } });
  });
  afterAll(() => ctx.close());

  it('limits resend requests from one address and says when to come back', async () => {
    const statuses: number[] = [];
    let blocked: request.Response | undefined;
    for (let index = 0; index < 6; index += 1) {
      const response = await post('/api/auth/resend-verification', { email: `ghost-${index}@lanefold.test` });
      statuses.push(response.status);
      blocked ??= response.status === 429 ? response : undefined;
    }
    expect(statuses).toEqual([202, 202, 202, 429, 429, 429]);
    expect(blocked?.headers['retry-after']).toBeDefined();
    expect(blocked?.body).toHaveProperty('code');
  });

  it('limits sign-ups on their own counter', async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      const response = await post('/api/auth/register', {
        email: `limit-${index}@lanefold.test`,
        name: 'Limit Test',
        password: 'Correct-Horse-7',
      });
      statuses.push(response.status);
    }
    expect(statuses).toEqual([202, 202, 202, 429, 429]);
  });

  it('limits guesses of verification codes', async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      statuses.push((await post('/api/auth/verify-email', { email: 'ghost@lanefold.test', code: '123456' })).status);
    }
    expect(statuses).toEqual([400, 400, 400, 429, 429]);
  });
});
