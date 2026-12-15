import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { DIGEST_QUEUE } from './digest.constants';
import { DigestProcessor } from './digest.processor';
import { DigestService } from './digest.service';

@Module({
  imports: [BullModule.registerQueue({ name: DIGEST_QUEUE })],
  providers: [DigestService],
  exports: [DigestService, BullModule],
})
export class DigestModule {}

@Module({ imports: [DigestModule], providers: [DigestProcessor] })
export class DigestWorkerModule {}
