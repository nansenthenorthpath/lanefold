import { HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from './app-exception';

export interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ErrorResult {
  status: number;
  body: ErrorBody;
}

const HTTP_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'UNPROCESSABLE',
  429: 'TOO_MANY_REQUESTS',
};

const SQLSTATE_UNIQUE = '23505';
const SQLSTATE_FOREIGN_KEY = '23503';
const SQLSTATE_CHECK = '23514';

function fromDatabase(error: Prisma.PrismaClientKnownRequestError): ErrorResult | null {
  const sqlState = typeof error.meta?.code === 'string' ? error.meta.code : undefined;
  if (error.code === 'P2002' || sqlState === SQLSTATE_UNIQUE) {
    return { status: 409, body: { code: 'UNIQUE_VIOLATION', message: 'A record with the same value already exists' } };
  }
  if (error.code === 'P2003' || sqlState === SQLSTATE_FOREIGN_KEY) {
    return { status: 422, body: { code: 'REFERENCE_INVALID', message: 'A referenced record does not exist' } };
  }
  if (error.code === 'P2025') {
    return { status: 404, body: { code: 'NOT_FOUND', message: 'The record was not found' } };
  }
  if (sqlState === SQLSTATE_CHECK) {
    return { status: 422, body: { code: 'CONSTRAINT_VIOLATED', message: 'The change breaks a data rule' } };
  }
  return null;
}

export function toErrorResponse(error: unknown): ErrorResult {
  if (error instanceof AppException) {
    return {
      status: error.status,
      body: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    };
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    const code = HTTP_CODES[status] ?? 'HTTP_ERROR';
    const response = error.getResponse();
    const message = typeof response === 'string' ? response : (response as { message?: unknown }).message;
    return { status, body: { code, message: typeof message === 'string' ? message : error.message } };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const mapped = fromDatabase(error);
    if (mapped) return mapped;
  }
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    body: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side' },
  };
}
