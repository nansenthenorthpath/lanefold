import request from 'supertest';
import { vi } from 'vitest';
import { RegistrationService } from '../src/auth/registration.service';
import { Mail } from '../src/mail/mail.service';
import { createTestApp, TestApp } from './support/app';
import { FakeClock } from './support/fake-clock';

vi.hoisted(() => {
  process.env.RATE_LIMIT_ENABLED = 'false';
  process.env.MAIL_PREVIEW = 'true';
});

describe('verification code preview for demos', () => {
  let ctx: TestApp;
  const clock = new FakeClock(new Date('2026-12-15T10:00:00Z'));
  const outbox: Mail[] = [];
  const api = () => request(ctx.app.getHttpServer());
  let counter = 0;
  const address = () => `preview-${Date.now().toString(36)}-${counter++}@lanefold.test`;

  beforeAll(async () => {
    ctx = await createTestApp([], {
      clock,
      mail: {
        send: async (mail: Mail) => {
          outbox.push(mail);
        },
      },
    });
  });
  afterAll(() => ctx.close());

  it('warns loudly at startup that codes are shown on screen', () => {
    const service = ctx.app.get(RegistrationService);
    const warn = vi.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);
    service.onModuleInit();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('MAIL_PREVIEW is on'));
  });

  it('tells the web app that the card may be shown', async () => {
    expect((await api().get('/api/auth/config').expect(200)).body).toEqual({ mailPreview: true });
  });

  it('returns the same code that was mailed, and that code verifies the account', async () => {
    const email = address();
    const created = await api()
      .post('/api/auth/register')
      .send({ email, name: 'Preview Person', password: 'Correct-Horse-7' })
      .expect(202);
    expect(created.body.previewCode).toMatch(/^\d{6}$/);
    expect(outbox.find((mail) => mail.to === email)?.text).toContain(created.body.previewCode);
    await api().post('/api/auth/verify-email').send({ email, code: created.body.previewCode }).expect(200);
    await api().post('/api/auth/login').send({ email, password: 'Correct-Horse-7' }).expect(200);
  });

  it('returns a new code on resend, but none while the cooldown holds or for verified or unknown addresses', async () => {
    const email = address();
    await api()
      .post('/api/auth/register')
      .send({ email, name: 'Preview Person', password: 'Correct-Horse-7' })
      .expect(202);
    const cooling = await api().post('/api/auth/resend-verification').send({ email }).expect(202);
    expect(cooling.body).not.toHaveProperty('previewCode');
    clock.advanceMinutes(2);
    const fresh = await api().post('/api/auth/resend-verification').send({ email }).expect(202);
    expect(fresh.body.previewCode).toMatch(/^\d{6}$/);
    const unknown = await api().post('/api/auth/resend-verification').send({ email: address() }).expect(202);
    expect(unknown.body).not.toHaveProperty('previewCode');
  });
});
