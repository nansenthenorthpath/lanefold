import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface RequestContext {
  requestId: string;
  clientId?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function requestContextMiddleware(request: Request, response: Response, next: NextFunction): void {
  const clientId = request.header('x-client-id');
  const requestId = request.header('x-request-id') ?? randomUUID();
  response.setHeader('x-request-id', requestId);
  storage.run({ requestId, clientId: clientId?.slice(0, 64) }, next);
}

export function currentContext(): RequestContext | undefined {
  return storage.getStore();
}
