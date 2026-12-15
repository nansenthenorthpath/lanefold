import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import type { Env } from '../config/env';
import { SearchModule } from '../search/search.module';
import { ExportService } from './export.service';
import { ImportsController } from './imports.controller';
import { ImportsExecutor } from './imports.executor';
import { ImportsProcessor } from './imports.processor';
import { IMPORT_QUEUE, ImportsService, MAX_BYTES } from './imports.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: IMPORT_QUEUE }),
    SearchModule,
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const directory = config.get('UPLOAD_DIR', { infer: true });
        return {
          storage: diskStorage({
            destination: (_request, _file, done) => {
              mkdirSync(directory, { recursive: true });
              done(null, directory);
            },
            filename: (_request, _file, done) => done(null, `${randomUUID()}.csv`),
          }),
          limits: { fileSize: MAX_BYTES, files: 1 },
        };
      },
    }),
  ],
  controllers: [ImportsController],
  providers: [ImportsService, ImportsExecutor, ExportService],
  exports: [ImportsExecutor],
})
export class ImportsModule {}

@Module({ imports: [ImportsModule], providers: [ImportsProcessor] })
export class ImportsWorkerModule {}
