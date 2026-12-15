import request from 'supertest';
import { vi } from 'vitest';
import { VERIFICATION_RESEND_COOLDOWN_SECONDS } from '@lanefold/shared';
import { Mail } from '../src/mail/mail.service';
import { hashCode } from '../src/auth/verification-token';
import { createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';
import { FakeClock } from './support/fake-clock';

vi.hoisted(() => {
  process.env.RATE_LIMIT_ENABLED = 'false';
  process.env.MAIL_PREVIEW = 'false';
});

const STRONG = 'Correct-Horse-7';

describe('registration and e-mail verification', () => {
  let ctx: TestApp;
  const clock = new FakeClock(new Date('2026-12-15T10:00:00Z'));
  const outbox: Mail[] = [];
  const send = vi.fn(async (mail: Mail) => {
    outbox.push(mail);
  });
  let counter = 0;
  const address = () => `new-${Date.now().toString(36)}-${counter++}@lanefold.test`;
  const api = () => request(ctx.app.getHttpServer());
  const mailsTo = (to: string) => outbox.filter((mail) => mail.to === to);
  const codeFrom = (mail: Mail | undefined) => /\b(\d{6})\b/.exec(mail?.text ?? '')?.[1] ?? '';
  const verify = (email: string, code: string) => api().post('/api/auth/verify-email').send({ email, code });
  const register = (email: string, extra: Record<string, unknown> = {}) =>
    api()
      .post('/api/auth/register')
      .send({ email, name: 'Nadia Kovalenko', password: STRONG, ...extra });

  beforeAll(async () => {
    ctx = await createTestApp([], { clock, mail: { send } });
  });
  afterAll(() => ctx.close());

  it('creates an unverified account, mails a six digit code and stores only a keyed hash of it', async () => {
    const email = address();
    const response = await register(email, { locale: 'en', timeZone: 'Europe/Warsaw' }).expect(202);
    expect(response.body).toEqual({
      status: 'verification_sent',
      cooldownSeconds: VERIFICATION_RESEND_COOLDOWN_SECONDS,
    });
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user).toMatchObject({
      emailVerifiedAt: null,
      locale: 'en',
      timeZone: 'Europe/Warsaw',
      name: 'Nadia Kovalenko',
    });
    expect(user.passwordHash).toMatch(/^\$argon2/);
    const [mail] = mailsTo(email);
    const code = codeFrom(mail);
    expect(code).toMatch(/^\d{6}$/);
    expect(mail?.subject).toBe('Confirm your e-mail for Lanefold');
    const rows = await ctx.prisma.emailVerificationToken.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toBe(hashCode(code, user.id, process.env.JWT_SECRET ?? ''));
    expect(rows[0]?.tokenHash).not.toContain(code);
    expect(rows[0]).toMatchObject({ usedAt: null, attempts: 0 });
    expect(rows[0]?.expiresAt.getTime()).toBe(clock.now().getTime() + 15 * 60_000);
  });

  it('never returns the code in a response while the preview flag is off', async () => {
    const email = address();
    const created = await register(email).expect(202);
    expect(created.body).not.toHaveProperty('previewCode');
    expect(JSON.stringify(created.body)).not.toMatch(/\d{6}/);
    clock.advanceMinutes(2);
    const again = await api().post('/api/auth/resend-verification').send({ email }).expect(202);
    expect(again.body).not.toHaveProperty('previewCode');
    expect((await api().get('/api/auth/config').expect(200)).body).toEqual({ mailPreview: false });
  });

  it('defaults the language and time zone when the client sends none', async () => {
    const email = address();
    await register(email).expect(202);
    expect(await ctx.prisma.user.findUniqueOrThrow({ where: { email } })).toMatchObject({
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
    });
  });

  it('answers a repeated sign-up exactly like a fresh one and creates no second account', async () => {
    const taken = (await createUser(ctx.prisma)).email;
    const fresh = await register(address()).expect(202);
    const again = await register(taken.toUpperCase()).expect(202);
    expect(again.body).toEqual(fresh.body);
    expect(await ctx.prisma.user.count({ where: { email: { equals: taken, mode: 'insensitive' } } })).toBe(1);
    const [notice] = mailsTo(taken);
    expect(notice?.text).toContain('/login');
    expect(codeFrom(notice)).toBe('');
    expect(await ctx.prisma.emailVerificationToken.count({ where: { user: { email: taken } } })).toBe(0);
  });

  it('treats e-mail case-insensitively', async () => {
    const email = address();
    await register(email.toUpperCase()).expect(202);
    expect(await ctx.prisma.user.count({ where: { email } })).toBe(1);
    await expect(
      ctx.prisma.$executeRaw`INSERT INTO users (email, name, password_hash) VALUES (${email.toUpperCase()}, 'x', 'x')`,
    ).rejects.toThrow();
  });

  it('survives two sign-ups for one address at the same moment', async () => {
    const email = address();
    const [a, b] = await Promise.all([register(email), register(email)]);
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(await ctx.prisma.user.count({ where: { email } })).toBe(1);
  });

  it.each([
    ['too short', 'Ab1', 'passwordTooShort'],
    ['without a digit', 'Correct-Horse-X', 'passwordNeedsDigit'],
    ['without an upper case letter', 'correct-horse-7', 'passwordNeedsUpper'],
    ['without a lower case letter', 'CORRECT-HORSE-7', 'passwordNeedsLower'],
  ])('refuses a password %s', async (_label, password, code) => {
    const email = address();
    const response = await register(email, { password }).expect(400);
    expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(JSON.stringify(response.body.details)).toContain(code);
    expect(await ctx.prisma.user.count({ where: { email } })).toBe(0);
  });

  it('refuses a malformed e-mail, an empty name, a bad time zone and unknown fields', async () => {
    await register('not-an-email').expect(400);
    await register(address(), { name: '   ' }).expect(400);
    const zone = await register(address(), { timeZone: 'Mars/Olympus' }).expect(400);
    expect(JSON.stringify(zone.body.details)).toContain('timeZoneInvalid');
    await register(address(), { locale: 'fr' }).expect(400);
    await register(address(), { surprise: true }).expect(400);
  });

  it('refuses sign-in until the address is confirmed, then lets the person in', async () => {
    const email = address();
    await register(email).expect(202);
    const blocked = await api().post('/api/auth/login').send({ email, password: STRONG }).expect(403);
    expect(blocked.body).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    const wrong = await api().post('/api/auth/login').send({ email, password: 'Wrong-Password-1' }).expect(401);
    expect(wrong.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });

    await verify(email, codeFrom(mailsTo(email)[0])).expect(200, { status: 'verified' });
    const ok = await api().post('/api/auth/login').send({ email, password: STRONG }).expect(200);
    expect(ok.body.user).toMatchObject({ email, name: 'Nadia Kovalenko' });
    const boards = await api().get('/api/boards').set('Authorization', `Bearer ${ok.body.accessToken}`).expect(200);
    expect(boards.body).toEqual([]);
  });

  it('accepts a code once', async () => {
    const email = address();
    await register(email).expect(202);
    const code = codeFrom(mailsTo(email)[0]);
    await verify(email, code).expect(200);
    const second = await verify(email, code).expect(409);
    expect(second.body).toMatchObject({ code: 'VERIFICATION_CODE_USED' });
  });

  it('accepts a code once even when sent three times at the same moment', async () => {
    const email = address();
    await register(email).expect(202);
    const code = codeFrom(mailsTo(email)[0]);
    const statuses = (await Promise.all([1, 2, 3].map(() => verify(email, code)))).map((response) => response.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
  });

  it('rejects a wrong code, a malformed code and an unknown address alike', async () => {
    const email = address();
    await register(email).expect(202);
    const code = codeFrom(mailsTo(email)[0]);
    const wrong = code === '000000' ? '000001' : '000000';
    const bad = await verify(email, wrong).expect(400);
    expect(bad.body).toMatchObject({ code: 'VERIFICATION_CODE_INVALID' });
    const ghost = await verify(address(), '123456').expect(400);
    expect(ghost.body).toMatchObject({ code: 'VERIFICATION_CODE_INVALID' });
    await verify(email, '12ab56').expect(400);
    await verify(email, '12345').expect(400);
    await api().post('/api/auth/verify-email').send({ email }).expect(400);
    await verify(email, code).expect(200);
  });

  it('locks a code after five wrong guesses, even for the right code, until a new one is requested', async () => {
    const email = address();
    await register(email).expect(202);
    const code = codeFrom(mailsTo(email)[0]);
    const wrong = code === '000000' ? '000001' : '000000';
    for (let attempt = 0; attempt < 5; attempt += 1) await verify(email, wrong).expect(400);
    const locked = await verify(email, code).expect(429);
    expect(locked.body).toMatchObject({ code: 'VERIFICATION_CODE_LOCKED' });
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { email } })).emailVerifiedAt).toBeNull();

    clock.advanceMinutes(2);
    await api().post('/api/auth/resend-verification').send({ email }).expect(202);
    const fresh = codeFrom(mailsTo(email)[1]);
    await verify(email, fresh).expect(200);
  });

  it('rejects an expired code and leaves the account unverified', async () => {
    const email = address();
    await register(email).expect(202);
    const code = codeFrom(mailsTo(email)[0]);
    clock.advanceMinutes(16);
    const expired = await verify(email, code).expect(410);
    expect(expired.body).toMatchObject({ code: 'VERIFICATION_CODE_EXPIRED' });
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { email } })).emailVerifiedAt).toBeNull();
    await api().post('/api/auth/resend-verification').send({ email }).expect(202);
    await verify(email, codeFrom(mailsTo(email)[1])).expect(200);
  });

  it('accepts a code just inside the expiry window', async () => {
    const email = address();
    await register(email).expect(202);
    clock.advanceMinutes(14);
    await verify(email, codeFrom(mailsTo(email)[0])).expect(200);
  });

  it('resends a code after the cooldown, retires the old one, and answers the same for unknown or verified addresses', async () => {
    const email = address();
    await register(email).expect(202);
    const sentBefore = outbox.length;
    await api().post('/api/auth/resend-verification').send({ email }).expect(202);
    expect(outbox.length).toBe(sentBefore);

    clock.advanceMinutes(2);
    const accepted = await api().post('/api/auth/resend-verification').send({ email }).expect(202);
    expect(mailsTo(email)).toHaveLength(2);
    const [first, second] = mailsTo(email).map((mail) => codeFrom(mail));
    const unknown = await api().post('/api/auth/resend-verification').send({ email: address() }).expect(202);
    const verified = await api()
      .post('/api/auth/resend-verification')
      .send({ email: (await createUser(ctx.prisma)).email })
      .expect(202);
    expect(unknown.body).toEqual(accepted.body);
    expect(verified.body).toEqual(accepted.body);
    expect(outbox.length).toBe(sentBefore + 1);
    if (first !== second) await verify(email, first ?? '').expect(400);
    await verify(email, second ?? '').expect(200);
  });

  it('keeps accounts that existed before verification was introduced signed in', async () => {
    const user = await createUser(ctx.prisma);
    await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD }).expect(200);
  });

  it('still answers 202 when the mail server is down', async () => {
    send.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    const email = address();
    await register(email).expect(202);
    expect(await ctx.prisma.user.count({ where: { email } })).toBe(1);
  });
});
