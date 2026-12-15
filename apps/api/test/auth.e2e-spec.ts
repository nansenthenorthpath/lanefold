import { Controller, Delete, Get, INestApplication, Param, Post } from '@nestjs/common';
import { BoardRole } from '@prisma/client';
import request from 'supertest';
import { BoardAccess } from '../src/access/board-access.decorator';
import { createBoard, createUser, PASSWORD } from './support/factories';
import { createTestApp, TestApp } from './support/app';

@Controller('probe')
class ProbeController {
  @Get('boards/:boardId')
  @BoardAccess('board.read')
  read(@Param('boardId') boardId: string) {
    return { boardId };
  }

  @Post('boards/:boardId/cards')
  @BoardAccess('card.write')
  write() {
    return { ok: true };
  }

  @Delete('boards/:boardId')
  @BoardAccess('board.manage')
  manage() {
    return { ok: true };
  }
}

describe('authentication and board access', () => {
  let ctx: TestApp;
  let http: INestApplication;
  let owner: { id: string; email: string };
  let editor: { id: string; email: string };
  let viewer: { id: string; email: string };
  let outsider: { id: string; email: string };
  let boardId: string;

  const login = (email: string, password = PASSWORD) =>
    request(http.getHttpServer()).post('/api/auth/login').send({ email, password });
  const tokenFor = async (email: string) => (await login(email).expect(200)).body.accessToken as string;

  beforeAll(async () => {
    ctx = await createTestApp([ProbeController]);
    http = ctx.app;
    owner = await createUser(ctx.prisma);
    editor = await createUser(ctx.prisma);
    viewer = await createUser(ctx.prisma);
    outsider = await createUser(ctx.prisma);
    const board = await createBoard(ctx.prisma, [
      { userId: owner.id, role: BoardRole.OWNER },
      { userId: editor.id, role: BoardRole.EDITOR },
      { userId: viewer.id, role: BoardRole.VIEWER },
    ]);
    boardId = board.id;
  });

  afterAll(() => ctx.close());

  describe('login', () => {
    it('returns a token and the user for valid credentials', async () => {
      const response = await login(owner.email).expect(200);
      expect(response.body.accessToken).toEqual(expect.any(String));
      expect(response.body.user).toMatchObject({ id: owner.id, email: owner.email });
      expect(response.body.user.passwordHash).toBeUndefined();
    });

    it('accepts the e-mail in any letter case', async () => {
      await login(owner.email.toUpperCase()).expect(200);
    });

    it('gives the same answer for a wrong password and an unknown e-mail', async () => {
      const wrongPassword = await login(owner.email, 'nope-nope-nope').expect(401);
      const unknownUser = await login('nobody@lanefold.test').expect(401);
      expect(wrongPassword.body).toEqual(unknownUser.body);
      expect(wrongPassword.body.code).toBe('INVALID_CREDENTIALS');
    });

    it('lists the invalid fields for a malformed request', async () => {
      const response = await request(http.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'not-an-email' })
        .expect(400);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      expect(response.body.details.map((issue: { field: string }) => issue.field)).toEqual(
        expect.arrayContaining(['email', 'password']),
      );
    });
  });

  describe('token', () => {
    it('is required for protected routes', async () => {
      await request(http.getHttpServer()).get(`/api/probe/boards/${boardId}`).expect(401);
      await request(http.getHttpServer()).get('/api/auth/me').expect(401);
    });

    it('rejects a tampered token', async () => {
      const token = await tokenFor(owner.email);
      await request(http.getHttpServer()).get('/api/auth/me').set('Authorization', `Bearer ${token}x`).expect(401);
    });

    it('identifies the current user', async () => {
      const token = await tokenFor(editor.email);
      const response = await request(http.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(response.body.id).toBe(editor.id);
    });
  });

  describe('board access', () => {
    const asUser = async (email: string) => ({ Authorization: `Bearer ${await tokenFor(email)}` });

    it('refuses someone who is not a member of the board', async () => {
      const response = await request(http.getHttpServer())
        .get(`/api/probe/boards/${boardId}`)
        .set(await asUser(outsider.email))
        .expect(403);
      expect(response.body.code).toBe('FORBIDDEN');
    });

    it('answers 404 for a board that does not exist', async () => {
      await request(http.getHttpServer())
        .get('/api/probe/boards/00000000-0000-4000-8000-00000000dead')
        .set(await asUser(owner.email))
        .expect(404);
    });

    it('lets a viewer read but not write', async () => {
      const headers = await asUser(viewer.email);
      await request(http.getHttpServer()).get(`/api/probe/boards/${boardId}`).set(headers).expect(200);
      await request(http.getHttpServer()).post(`/api/probe/boards/${boardId}/cards`).set(headers).expect(403);
    });

    it('lets an editor write but not manage the board', async () => {
      const headers = await asUser(editor.email);
      await request(http.getHttpServer()).post(`/api/probe/boards/${boardId}/cards`).set(headers).expect(201);
      await request(http.getHttpServer()).delete(`/api/probe/boards/${boardId}`).set(headers).expect(403);
    });

    it('lets the owner manage the board', async () => {
      await request(http.getHttpServer())
        .delete(`/api/probe/boards/${boardId}`)
        .set(await asUser(owner.email))
        .expect(200);
    });
  });
});
