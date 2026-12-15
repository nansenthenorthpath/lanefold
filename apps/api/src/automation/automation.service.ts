import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { NotificationsService } from '../notifications/notifications.service';
import { Tx } from '../prisma/transaction-runner';
import { EventSink } from '../realtime/events';
import { currentAutomation } from './automation-context';
import { matchesTrigger, type TriggerEvent } from './automation-logic';
import { MAX_DEPTH, triggerSchema } from './automation-schema';

export const AUTOMATION_QUEUE = 'automation';

export interface CollectInput {
  boardId: string;
  cardId: string;
  cardTitle: string;
  event: TriggerEvent;
  eventKey?: string;
}

@Injectable()
export class AutomationService {
  constructor(
    @InjectQueue(AUTOMATION_QUEUE) private readonly queue: Queue,
    private readonly notifications: NotificationsService,
  ) {}

  async collect(tx: Tx, events: EventSink, input: CollectInput): Promise<void> {
    const rules = await tx.automationRule.findMany({ where: { boardId: input.boardId, enabled: true } });
    const matching = rules.filter((rule) => {
      const parsed = triggerSchema.safeParse(rule.trigger);
      return parsed.success && matchesTrigger(parsed.data, input.event);
    });
    if (matching.length === 0) return;

    const parent = currentAutomation();
    const depth = parent ? parent.depth + 1 : 0;
    const eventKey = input.eventKey ?? `${input.event.type}:${input.cardId}:${randomUUID()}`;
    const queued: string[] = [];

    for (const rule of matching) {
      const tooDeep = depth > MAX_DEPTH;
      const snapshot = { name: rule.name, trigger: rule.trigger, conditions: rule.conditions, actions: rule.actions };
      const rows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO automation_runs (rule_id, board_id, card_id, card_title, rule_name, rule, trigger_type, event_key, depth, status, error, finished_at)
        VALUES (${rule.id}::uuid, ${input.boardId}::uuid, ${input.cardId}::uuid, ${input.cardTitle}, ${rule.name}, ${JSON.stringify(snapshot)}::jsonb,
                ${input.event.type}, ${eventKey}, ${depth}, ${tooDeep ? 'FAILED' : 'QUEUED'}::automation_run_status,
                ${tooDeep ? `Stopped: the chain of automations is deeper than ${MAX_DEPTH} steps` : null}, ${tooDeep ? new Date() : null})
        ON CONFLICT (rule_id, event_key) DO NOTHING
        RETURNING id::text AS id`;
      const id = rows[0]?.id;
      if (!id) continue;
      if (tooDeep)
        await this.notifyOwners(
          tx,
          events,
          input.boardId,
          rule.name,
          id,
          input.cardTitle,
          `The chain of automations is deeper than ${MAX_DEPTH} steps`,
        );
      else queued.push(id);
    }
    if (queued.length > 0) events.defer(() => this.enqueue(queued));
  }

  async enqueue(runIds: string[]): Promise<void> {
    for (const id of runIds) await this.queue.add('run', { runId: id }, { jobId: id });
  }

  async notifyOwners(
    tx: Tx,
    events: EventSink,
    boardId: string,
    ruleName: string,
    runId: string,
    cardTitle: string | null,
    error: string,
  ): Promise<void> {
    const owners = await tx.boardMember.findMany({ where: { boardId, role: 'OWNER' }, select: { userId: true } });
    for (const owner of owners) {
      await this.notifications.notifySystem(tx, events, {
        userId: owner.userId,
        boardId,
        summary: { kind: 'automation_failed', ruleName, runId, cardTitle, error } as Prisma.InputJsonObject as Record<
          string,
          unknown
        >,
      });
    }
  }
}
