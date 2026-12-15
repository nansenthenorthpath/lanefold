import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { ImportsExecutor } from './imports.executor';
import { IMPORT_QUEUE } from './imports.service';

@Processor(IMPORT_QUEUE, { concurrency: 1, lockDuration: 120_000 })
export class ImportsProcessor extends WorkerHost {
  private readonly logger = new Logger(ImportsProcessor.name);

  constructor(
    private readonly executor: ImportsExecutor,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async process(job: Job<{ importId: string }>): Promise<void> {
    await this.executor.run(job.data.importId);
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<{ importId: string }> | undefined, error: Error): Promise<void> {
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
    this.logger.error(`Import ${job.data.importId} failed: ${error.message}`);
    await this.prisma.import.update({
      where: { id: job.data.importId },
      data: { status: 'FAILED', error: error.message.slice(0, 500), finishedAt: new Date() },
    });
  }
}
