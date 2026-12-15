import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { DigestService } from './digest.service';
import { DIGEST_QUEUE } from './digest.constants';

export const DIGEST_EVERY_MS = 60_000;

@Processor(DIGEST_QUEUE, { concurrency: 1 })
export class DigestProcessor extends WorkerHost implements OnModuleInit {
  constructor(
    private readonly digest: DigestService,
    @InjectQueue(DIGEST_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'digest-sweep',
      { every: DIGEST_EVERY_MS },
      { name: 'sweep', opts: { removeOnComplete: true, removeOnFail: true } },
    );
  }

  async process(): Promise<void> {
    await this.digest.sweep();
  }
}
