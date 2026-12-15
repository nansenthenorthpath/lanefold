import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { DigestProcessor } from './digest.processor';
import { DigestService } from './digest.service';

export const DIGEST_QUEUE = 'digest';

@Module({
  imports: [BullModule.registerQueue({ name: DIGEST_QUEUE })],
  providers: [DigestService],
  exports: [DigestService],
})
export class DigestModule {}

@Module({ imports: [DigestModule], providers: [DigestProcessor] })
export class DigestWorkerModule {}
