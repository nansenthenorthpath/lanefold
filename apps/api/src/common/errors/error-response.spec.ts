import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from './app-exception';
import { toErrorResponse } from './error-response';

const prismaError = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('db error', { code, clientVersion: 'test', meta });

describe('toErrorResponse', () => {
  it('keeps the code, message and details of an application error', () => {
    const result = toErrorResponse(new AppException(409, 'CARD_CONFLICT', 'Changed by someone else', { version: 4 }));
    expect(result).toEqual({
      status: 409,
      body: { code: 'CARD_CONFLICT', message: 'Changed by someone else', details: { version: 4 } },
    });
  });

  it('maps framework exceptions to stable codes', () => {
    expect(toErrorResponse(new NotFoundException()).body.code).toBe('NOT_FOUND');
    expect(toErrorResponse(new ForbiddenException()).body.code).toBe('FORBIDDEN');
    expect(toErrorResponse(new BadRequestException('x')).status).toBe(400);
  });

  it('turns a unique violation into 409', () => {
    const result = toErrorResponse(prismaError('P2002', { target: ['email'] }));
    expect(result.status).toBe(409);
    expect(result.body.code).toBe('UNIQUE_VIOLATION');
  });

  it('turns a foreign key violation into 422', () => {
    expect(toErrorResponse(prismaError('P2003')).status).toBe(422);
  });

  it('turns a missing record into 404', () => {
    expect(toErrorResponse(prismaError('P2025')).status).toBe(404);
  });

  it('turns a raw CHECK violation into 422', () => {
    const result = toErrorResponse(prismaError('P2010', { code: '23514', message: 'card_count_within_wip' }));
    expect(result.status).toBe(422);
    expect(result.body.code).toBe('CONSTRAINT_VIOLATED');
  });

  it('hides the internals of an unknown error', () => {
    const result = toErrorResponse(new Error('connection string postgres://secret'));
    expect(result.status).toBe(500);
    expect(JSON.stringify(result.body)).not.toContain('secret');
  });
});
