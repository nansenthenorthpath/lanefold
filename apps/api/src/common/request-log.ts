import type { NextFunction, Request, Response } from 'express';

export function requestLogMiddleware(request: Request, response: Response, next: NextFunction): void {
  const started = process.hrtime.bigint();
  response.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
    const line = {
      level: response.statusCode >= 500 ? 'error' : response.statusCode >= 400 ? 'warn' : 'info',
      time: new Date().toISOString(),
      msg: 'request',
      requestId: response.getHeader('x-request-id'),
      method: request.method,
      path: request.originalUrl.split('?')[0],
      status: response.statusCode,
      durationMs: Math.round(durationMs * 10) / 10,
    };
    process.stdout.write(`${JSON.stringify(line)}\n`);
  });
  next();
}
