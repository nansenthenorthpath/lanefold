import request from 'supertest';
import { createTestApp, TestApp } from './support/app';

describe('demo mode', () => {
  let ctx: TestApp;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(() => ctx.close());

  it('is off unless switched on: no accounts and no password are exposed, and no token is needed to ask', async () => {
    const response = await request(ctx.app.getHttpServer()).get('/api/demo').expect(200);
    expect(response.body).toEqual({ enabled: false, password: null, accounts: [] });
  });
});
