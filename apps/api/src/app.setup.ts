import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import type { Env } from './config/env';
import { requestLogMiddleware } from './common/request-log';
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter';
import { requestContextMiddleware } from './common/request-context';
import { createValidationPipe } from './common/validation';

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Lanefold API')
    .setDescription('Boards, cards, search, real-time updates and automations')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, config);
}

export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const express = app as NestExpressApplication;
  express.set('trust proxy', 1);
  express.disable('x-powered-by');
  express.useBodyParser('json', { limit: config.get('BODY_LIMIT', { infer: true }) });
  express.useBodyParser('urlencoded', { extended: false, limit: config.get('BODY_LIMIT', { infer: true }) });
  app.use((request: Request, response: Response, next: NextFunction) =>
    request.path.startsWith('/api/docs')
      ? helmet({ contentSecurityPolicy: false })(request, response, next)
      : helmet()(request, response, next),
  );
  app.enableCors({ origin: config.get('corsOrigins', { infer: true }), credentials: false });
  app.use(requestContextMiddleware);
  if (config.get('LOG_REQUESTS', { infer: true }) === 'true') app.use(requestLogMiddleware);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());
  SwaggerModule.setup('api/docs', app, buildOpenApi(app));
}
