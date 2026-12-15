import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { Env } from './config/env';
import { installGracefulShutdown } from './common/graceful-shutdown';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    logger: process.env.NODE_ENV === 'production' ? new ConsoleLogger({ json: true }) : undefined,
  });
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  configureApp(app);
  installGracefulShutdown(app, 'api');
  const port = config.get('PORT', { infer: true });
  await app.listen(port, '0.0.0.0');
  new Logger('bootstrap').log(`API listening on :${port}`);
}

void bootstrap();
