import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { BulkExecutor } from './bulk.executor';
import { BULK_QUEUE } from './bulk.service';

@Processor(BULK_QUEUE, { concurrency: 2 })
export class BulkProcessor extends WorkerHost {
  private readonly logger = new Logger(BulkProcessor.name);

  constructor(
    private readonly executor: BulkExecutor,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async process(job: Job<{ jobId: string }>): Promise<void> {
    await this.executor.run(job.data.jobId);
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<{ jobId: string }> | undefined, error: Error): Promise<void> {
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
    this.logger.error(`Bulk job ${job.data.jobId} failed: ${error.message}`);
    await this.prisma.bulkJob.update({
      where: { id: job.data.jobId },
      data: { status: 'FAILED', error: error.message.slice(0, 500), finishedAt: new Date() },
    });
  }
}
