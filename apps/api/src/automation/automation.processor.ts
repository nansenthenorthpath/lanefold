import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { AutomationExecutor } from './automation.executor';
import { AUTOMATION_QUEUE } from './automation.service';
import { AutomationScheduler } from './automation.scheduler';

export const SWEEP_EVERY_MS = 30_000;

@Processor(AUTOMATION_QUEUE, { concurrency: 4 })
export class AutomationProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(AutomationProcessor.name);

  constructor(
    private readonly executor: AutomationExecutor,
    private readonly scheduler: AutomationScheduler,
    private readonly prisma: PrismaService,
    @InjectQueue(AUTOMATION_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      'automation-sweep',
      { every: SWEEP_EVERY_MS },
      { name: 'sweep', opts: { removeOnComplete: true, removeOnFail: true } },
    );
  }

  async process(job: Job<{ runId?: string }>): Promise<void> {
    if (job.name === 'sweep') {
      await this.scheduler.sweep();
      return;
    }
    if (job.data.runId) await this.executor.run(job.data.runId);
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<{ runId?: string }> | undefined, error: Error): Promise<void> {
    if (!job?.data.runId || job.attemptsMade < (job.opts.attempts ?? 1)) return;
    this.logger.error(`Automation run ${job.data.runId} failed: ${error.message}`);
    await this.prisma.automationRun.update({
      where: { id: job.data.runId },
      data: {
        status: 'FAILED',
        error: `Temporary failure that did not recover: ${error.message}`.slice(0, 500),
        finishedAt: new Date(),
      },
    });
  }
}
