import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { PrismaService } from './prisma.service';
import { TransactionRunner } from './transaction-runner';

@Global()
@Module({
  providers: [
    {
      provide: PrismaService,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => new PrismaService(config.get('DATABASE_URL', { infer: true })),
    },
    TransactionRunner,
  ],
  exports: [PrismaService, TransactionRunner],
})
export class PrismaModule {}
