import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inject } from 'vitest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { PrismaService } from '../../src/prisma/prisma.service';

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  url: string;
  close: () => Promise<void>;
}

export async function createTestApp(
  controllers: Type<unknown>[] = [],
  options: { listen?: boolean } = {},
): Promise<TestApp> {
  const databaseUrl = inject('databaseUrl');
  process.env.DATABASE_URL = databaseUrl;
  process.env.REDIS_URL = inject('redisUrl');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule], controllers })
    .overrideProvider(PrismaService)
    .useFactory({ factory: () => new PrismaService(databaseUrl) })
    .compile();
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
