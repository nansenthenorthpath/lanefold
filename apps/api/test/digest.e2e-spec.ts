import { INestApplication } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { DigestService } from '../src/digest/digest.service';
import { Mail } from '../src/mail/mail.service';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';
import { FakeClock } from './support/fake-clock';

class FakeMail {
  sent: Mail[] = [];
  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
  }
  to(email: string) {
    return this.sent.filter((mail) => mail.to === email);
  }
}

describe('email digest', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let digest: DigestService;
  const mail = new FakeMail();
  const clock = new FakeClock(new Date('2026-12-15T05:00:00Z'));
  const api = () => request(http.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp([], { mail, clock });
    http = ctx.app;
    digest = http.get(DigestService);
  }, 120_000);
  afterAll(() => ctx.close());

  async function person(name: string, tz = 'Europe/Kyiv') {
    const user = await createUser(ctx.prisma, name);
    await ctx.prisma.user.update({ where: { id: user.id }, data: { timeZone: tz } });
    const login = await api().post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    return { ...user, token: login.body.accessToken as string };
  }

  async function workspace(userId: string) {
    const board = await createBoard(ctx.prisma, [{ userId, role: BoardRole.OWNER }], 'Mobile release');
    const todo = await ctx.prisma.column.create({ data: { boardId: board.id, name: 'Todo', position: 'F' } });
    const done = await ctx.prisma.column.create({
      data: { boardId: board.id, name: 'Done', position: 'T', isDone: true },
    });
    return { boardId: board.id, todo: todo.id, done: done.id };
  }

  const card = (
    env: { boardId: string; todo: string },
    userId: string,
    title: string,
    deadline: string,
    position: string,
    column = env.todo,
  ) =>
    ctx.prisma.card.create({
      data: {
        boardId: env.boardId,
        columnId: column,
        title,
        deadline: new Date(deadline),
        assigneeId: userId,
        position,
      },
    });

  it('sends one digest at 09:00 local time with due, overdue and mentioned cards, and nothing twice', async () => {
    clock.set(new Date('2026-12-15T05:00:00Z'));
    const anna = await person('Anna Kovalenko');
    const bohdan = await person('Bohdan Melnyk');
    const env = await workspace(anna.id);
    await ctx.prisma.boardMember.create({ data: { boardId: env.boardId, userId: bohdan.id, role: BoardRole.EDITOR } });
    await card(env, anna.id, 'Submit the store listing', '2026-12-16T10:00:00Z', 'a1');
    await card(env, anna.id, 'Fix the crash on cold start', '2026-12-14T10:00:00Z', 'a2');
    await card(env, anna.id, 'Already shipped', '2026-12-14T10:00:00Z', 'a3', env.done);
    const mentioned = await card(env, bohdan.id, 'Review the changelog', '2027-02-01T10:00:00Z', 'a4');
    const comment = await ctx.prisma.comment.create({
      data: {
        cardId: mentioned.id,
        boardId: env.boardId,
        authorId: bohdan.id,
        body: `Please check <@${anna.id}> the wording`,
        createdAt: new Date('2026-12-15T03:00:00Z'),
      },
    });
    await ctx.prisma.commentMention.create({ data: { commentId: comment.id, userId: anna.id, boardId: env.boardId } });

    await digest.sweep();
    expect(mail.to(anna.email)).toHaveLength(0);

    clock.set(new Date('2026-12-15T07:00:00Z'));
    await Promise.all([digest.sweep(), digest.sweep()]);
    await digest.sweep();
    const sent = mail.to(anna.email);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toBe('Ваш день: 1 прострочено, 1 згадка');
    expect(sent[0]?.text).toContain('Fix the crash on cold start');
    expect(sent[0]?.text).toContain('Review the changelog');
    expect(sent[0]?.text).not.toContain('Already shipped');
    expect(mail.to(bohdan.email)).toHaveLength(0);

    clock.set(new Date('2026-12-15T09:00:00Z'));
    await digest.sweep();
    expect(mail.to(anna.email)).toHaveLength(1);

    clock.set(new Date('2026-12-16T07:00:00Z'));
    await Promise.all([digest.sweep(), digest.sweep(), digest.sweep()]);
    const next = mail.to(anna.email);
    expect(next).toHaveLength(2);
    expect(next[1]?.subject).toBe('Ваш день: 1 на сьогодні, 1 прострочено');
    const logs = await ctx.prisma.digestLog.findMany({ where: { userId: anna.id }, orderBy: { localDate: 'asc' } });
    expect(logs.map((log) => log.status)).toEqual(['SENT', 'SENT']);
  });

  it('writes nothing when there is nothing to say', async () => {
    clock.set(new Date('2026-12-20T05:00:00Z'));
    const quiet = await person('Quiet User');
    await digest.sweep();
    clock.set(new Date('2026-12-20T07:00:00Z'));
    await digest.sweep();
    expect(mail.to(quiet.email)).toHaveLength(0);
    const logs = await ctx.prisma.digestLog.findMany({ where: { userId: quiet.id } });
    expect(logs.map((log) => log.status)).toEqual(['EMPTY']);
  });

  it('keeps the old zone for the already scheduled digest and uses the new one after it', async () => {
    clock.set(new Date('2026-12-22T05:00:00Z'));
    const user = await person('Dana Zone');
    const env = await workspace(user.id);
    await card(env, user.id, 'Late invoice', '2026-12-01T10:00:00Z', 'a1');
    await digest.sweep();
    const scheduled = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(scheduled.nextDigestAt?.toISOString()).toBe('2026-12-22T07:00:00.000Z');

    const patch = await api()
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ timeZone: 'Asia/Tokyo' })
      .expect(200);
    expect(patch.body.timeZone).toBe('Asia/Tokyo');
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).nextDigestAt?.toISOString()).toBe(
      '2026-12-22T07:00:00.000Z',
    );

    clock.set(new Date('2026-12-22T07:00:00Z'));
    await digest.sweep();
    expect(mail.to(user.email)).toHaveLength(1);
    const after = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.nextDigestAt?.toISOString()).toBe('2026-12-23T00:00:00.000Z');
    expect(after.nextDigestZone).toBe('Asia/Tokyo');
  });

  it('does not send while turned off, and does not catch up after being turned back on', async () => {
    clock.set(new Date('2026-12-29T05:00:00Z'));
    const user = await person('Olga Optout');
    const env = await workspace(user.id);
    await card(env, user.id, 'Overdue forever', '2026-12-01T10:00:00Z', 'a1');
    await api()
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ digestEnabled: false })
      .expect(200);
    await digest.sweep();
    clock.set(new Date('2026-12-29T07:00:00Z'));
    await digest.sweep();
    clock.set(new Date('2026-12-30T07:00:00Z'));
    await digest.sweep();
    expect(mail.to(user.email)).toHaveLength(0);

    await api()
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ digestEnabled: true })
      .expect(200);
    await digest.sweep();
    expect(mail.to(user.email)).toHaveLength(0);
    clock.set(new Date('2026-12-31T07:00:00Z'));
    await digest.sweep();
    expect(mail.to(user.email)).toHaveLength(1);
  });

  it('skips a digest that is more than twelve hours late after downtime', async () => {
    clock.set(new Date('2027-01-05T05:00:00Z'));
    const user = await person('Late Lena');
    const env = await workspace(user.id);
    await card(env, user.id, 'Old thing', '2026-12-01T10:00:00Z', 'a1');
    await digest.sweep();
    clock.set(new Date('2027-01-05T21:00:00Z'));
    await digest.sweep();
    expect(mail.to(user.email)).toHaveLength(0);
    const logs = await ctx.prisma.digestLog.findMany({ where: { userId: user.id } });
    expect(logs.map((log) => log.status)).toEqual(['SKIPPED']);
  });

  it('writes in English for English users and rejects bad profile values', async () => {
    clock.set(new Date('2027-01-12T05:00:00Z'));
    const user = await person('Nick English');
    await api().patch('/api/auth/me').set('Authorization', `Bearer ${user.token}`).send({ locale: 'en' }).expect(200);
    const env = await workspace(user.id);
    await card(env, user.id, 'Prepare the demo', '2027-01-11T10:00:00Z', 'a1');
    await digest.sweep();
    clock.set(new Date('2027-01-12T07:00:00Z'));
    await digest.sweep();
    expect(mail.to(user.email)[0]?.subject).toBe('Your day: 1 overdue');

    const header = { Authorization: `Bearer ${user.token}` };
    expect(
      (await api().patch('/api/auth/me').set(header).send({ timeZone: 'Mars/Olympus' }).expect(422)).body.code,
    ).toBe('VALIDATION_FAILED');
    await api().patch('/api/auth/me').set(header).send({ locale: 'de' }).expect(422);
    await api().patch('/api/auth/me').set(header).send({ digestEnabled: 'yes' }).expect(422);
    await api().patch('/api/auth/me').send({ locale: 'en' }).expect(401);
  });
});
