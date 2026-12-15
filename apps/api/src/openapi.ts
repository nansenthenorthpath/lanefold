import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

async function main(): Promise<void> {
  process.env.DATABASE_URL ??= 'postgresql://openapi:openapi@localhost:5432/openapi';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.JWT_SECRET ??= 'openapi-generation-only-secret';

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('./app.module');
  const { buildOpenApi } = await import('./app.setup');

  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  writeFileSync(resolve(__dirname, '../openapi.json'), JSON.stringify(buildOpenApi(app), null, 2));
  await app.close();
}

main().then(
  () => process.exit(0),
  () => process.exit(1),
);
