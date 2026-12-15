import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inject } from 'vitest';
import { AppModule } from '../../src/app.module';
import { AutomationWorkerModule } from '../../src/automation/automation.module';
import { DigestWorkerModule } from '../../src/digest/digest.module';
import { ImportsWorkerModule } from '../../src/imports/imports.module';
import { BulkWorkerModule } from '../../src/bulk/bulk.module';
import { MailService } from '../../src/mail/mail.service';
import { configureApp } from '../../src/app.setup';
import { Clock } from '../../src/common/clock';
import { PrismaService } from '../../src/prisma/prisma.service';

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  url: string;
  close: () => Promise<void>;
}

export async function createTestApp(
  controllers: Type<unknown>[] = [],
  options: { listen?: boolean; clock?: Clock; worker?: boolean; mail?: Pick<MailService, 'send'> } = {},
): Promise<TestApp> {
  const databaseUrl = inject('databaseUrl');
  process.env.DATABASE_URL = databaseUrl;
  process.env.REDIS_URL = inject('redisUrl');
  let builder = Test.createTestingModule({
    imports: options.worker
      ? [AppModule, BulkWorkerModule, AutomationWorkerModule, ImportsWorkerModule, DigestWorkerModule]
      : [AppModule],
    controllers,
  })
    .overrideProvider(PrismaService)
    .useFactory({ factory: () => new PrismaService(databaseUrl) });
  if (options.clock) builder = builder.overrideProvider(Clock).useValue(options.clock);
  if (options.mail) builder = builder.overrideProvider(MailService).useValue(options.mail);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  let url = '';
  if (options.listen) {
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  }
  return { app, prisma: app.get(PrismaService), url, close: () => app.close() };
}
