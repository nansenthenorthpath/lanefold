import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';
import { AccessModule } from './access/access.module';
import { AutomationCoreModule, AutomationWorkerModule } from './automation/automation.module';
import { BulkWorkerModule } from './bulk/bulk.module';
import { DigestWorkerModule } from './digest/digest.module';
import { ImportsWorkerModule } from './imports/imports.module';
import { MailModule } from './mail/mail.module';
import { CommonModule } from './common/common.module';
import { parseEnv } from './config/env';
import { NotificationsModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.module';
import { QueueModule } from './queue/queue.module';
import { RealtimeModule } from './realtime/realtime.module';
import { SearchModule } from './search/search.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: (raw) => parseEnv(raw) }),
    CommonModule,
    PrismaModule,
    RealtimeModule,
    AccessModule,
    NotificationsModule,
    QueueModule,
    SearchModule,
    BulkWorkerModule,
    MailModule,
    AutomationCoreModule,
    AutomationWorkerModule,
    ImportsWorkerModule,
    DigestWorkerModule,
  ],
})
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
