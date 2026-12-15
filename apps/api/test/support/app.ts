import { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inject } from 'vitest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { PrismaService } from '../../src/prisma/prisma.service';

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  close: () => Promise<void>;
}

export async function createTestApp(controllers: Type<unknown>[] = []): Promise<TestApp> {
  const url = inject('databaseUrl');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule], controllers })
    .overrideProvider(PrismaService)
    .useFactory({ factory: () => new PrismaService(url) })
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return { app, prisma: app.get(PrismaService), close: () => app.close() };
}
