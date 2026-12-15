import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BoardEvent, EventSink } from '../realtime/events';
import { RealtimeBus } from '../realtime/realtime-bus';
import { PrismaService } from './prisma.service';

export type Tx = Prisma.TransactionClient;

@Injectable()
export class TransactionRunner {
  private readonly logger = new Logger(TransactionRunner.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bus: RealtimeBus,
  ) {}

  async run<T>(work: (tx: Tx, events: EventSink) => Promise<T>): Promise<T> {
    const pending: BoardEvent[] = [];
    const deferred: (() => Promise<void>)[] = [];
    const sink: EventSink = { emit: (event) => void pending.push(event), defer: (task) => void deferred.push(task) };
    const result = await this.prisma.$transaction((tx) => work(tx, sink), { maxWait: 5000, timeout: 15000 });
    if (pending.length > 0) await this.bus.publish(pending);
    for (const task of deferred) {
      try {
        await task();
      } catch (error) {
        this.logger.warn(`A deferred task failed: ${String(error)}`);
      }
    }
    return result;
  }
}
