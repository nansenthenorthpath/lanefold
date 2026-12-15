import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true })] })
class WorkerModule {}

async function bootstrap(): Promise<void> {
  const logger = new Logger('worker');
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();

  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', { maxRetriesPerRequest: null });
  redis.on('error', (error: Error) => logger.warn(`Redis: ${error.message}`));
  await redis.ping();
  logger.log('Worker started and connected to Redis (queue processors are registered per feature)');

  const shutdown = async (): Promise<void> => {
    redis.disconnect();
    await app.close();
  };
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());
}

void bootstrap();
