import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CardMovesService } from '../cards/card-moves.service';
import { CardsService } from '../cards/cards.service';
import { ChecklistService } from '../checklist/checklist.service';
import { CommentsService } from '../comments/comments.service';
import { AppException } from '../common/errors/app-exception';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionRunner } from '../prisma/transaction-runner';
import { runAsAutomation } from './automation-context';
import { evaluateAll, type CardState } from './automation-logic';
import { actionSchema, conditionSchema, type Action } from './automation-schema';
import { AutomationService } from './automation.service';

interface Result {
  type: string;
  ok: boolean;
  error?: string;
  code?: string;
}

@Injectable()
export class AutomationExecutor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionRunner,
    private readonly cards: CardsService,
    private readonly moves: CardMovesService,
    private readonly checklist: ChecklistService,
    private readonly comments: CommentsService,
    private readonly mail: MailService,
    private readonly automation: AutomationService,
  ) {}

  async run(runId: string): Promise<void> {
    const run = await this.prisma.automationRun.findUnique({ where: { id: runId } });
    if (!run || !['QUEUED', 'RUNNING'].includes(run.status)) return;
    await this.prisma.automationRun.update({
      where: { id: runId },
      data: { status: 'RUNNING', attempts: { increment: 1 }, startedAt: run.startedAt ?? new Date() },
    });

    const rule = run.rule as { name: string; conditions: unknown[]; actions: unknown[] };
    const conditions = rule.conditions.map((entry) => conditionSchema.parse(entry));
    const actions = rule.actions.map((entry) => actionSchema.parse(entry));

    const card = run.cardId
      ? await this.prisma.card.findUnique({
          where: { id: run.cardId },
          include: { labels: { select: { labelId: true } }, column: { select: { isDone: true } } },
        })
      : null;
    if (!card) return this.finish(runId, 'SKIPPED', 'The card no longer exists');
    if (card.archivedAt) return this.finish(runId, 'SKIPPED', 'The card is archived');
    if (run.triggerType === 'deadline.reached') {
      const expected = run.eventKey.split(':').slice(2).join(':');
      if (card.deadline?.toISOString() !== expected) return this.finish(runId, 'SKIPPED', 'The deadline was changed');
    }
    const state: CardState = {
      priority: card.priority,
      assigneeId: card.assigneeId,
      labelIds: card.labels.map((link) => link.labelId),
      columnId: card.columnId,
      inDoneColumn: card.column?.isDone === true,
      custom: card.custom as Record<string, unknown>,
    };
    if (!evaluateAll(conditions, state)) return this.finish(runId, 'SKIPPED', 'The conditions were not met');

    const results = ((run.results as Result[] | null) ?? []).slice();
    await runAsAutomation({ ruleId: run.ruleId, ruleName: rule.name, depth: run.depth }, async () => {
      for (const [index, action] of actions.entries()) {
        if (results[index]) continue;
        try {
          await this.perform(action, card.id, card.boardId, rule.name);
          results[index] = { type: action.type, ok: true };
        } catch (error) {
          if (!(error instanceof AppException)) {
            await this.prisma.automationRun.update({
              where: { id: runId },
              data: { results: results as unknown as Prisma.InputJsonValue },
            });
            throw error;
          }
          results[index] = { type: action.type, ok: false, error: error.message, code: error.code };
        }
        await this.prisma.automationRun.update({
          where: { id: runId },
          data: { results: results as unknown as Prisma.InputJsonValue },
        });
      }
    });

    const failed = results.find((entry) => !entry.ok);
    await this.prisma.automationRun.update({
      where: { id: runId },
      data: { status: failed ? 'FAILED' : 'SUCCESS', error: failed?.error ?? null, finishedAt: new Date() },
    });
    if (failed) {
      await this.transactions.run((tx, events) =>
        this.automation.notifyOwners(
          tx,
          events,
          card.boardId,
          rule.name,
          runId,
          card.title,
          failed.error ?? 'The action failed',
        ),
      );
    }
  }

  private async finish(runId: string, status: 'SKIPPED' | 'FAILED', error: string): Promise<void> {
    await this.prisma.automationRun.update({ where: { id: runId }, data: { status, error, finishedAt: new Date() } });
  }

  private async perform(action: Action, cardId: string, boardId: string, ruleName: string): Promise<void> {
    const patch = (data: Record<string, unknown>) =>
      this.transactions.run((tx, events) =>
        this.cards.applyPatch(tx, events, cardId, null, data as never, { ignoreVersion: true }),
      );
    switch (action.type) {
      case 'assign':
        await patch({ assigneeId: action.assigneeId });
        return;
      case 'priority':
        await patch({ priority: action.priority });
        return;
      case 'addLabel':
      case 'removeLabel': {
        const current = (await this.prisma.cardLabel.findMany({ where: { cardId }, select: { labelId: true } })).map(
          (link) => link.labelId,
        );
        const next =
          action.type === 'addLabel'
            ? [...new Set([...current, action.labelId])]
            : current.filter((id) => id !== action.labelId);
        await patch({ labelIds: next });
        return;
      }
      case 'move':
        await this.moves.move(cardId, null, { columnId: action.columnId });
        return;
      case 'addChecklistItem':
        await this.checklist.add(cardId, null, { text: action.text });
        return;
      case 'checkAllChecklist':
        await this.checklist.checkAll(cardId, null);
        return;
      case 'comment':
        await this.comments.create(cardId, null, action.body, `automation: ${ruleName}`);
        return;
      case 'email': {
        const recipient = await this.recipient(action.to, cardId, boardId);
        if (!recipient)
          throw new AppException(
            422,
            'NO_RECIPIENT',
            action.to === 'assignee'
              ? 'The card has no assignee to send the e-mail to'
              : 'The board has no owner to send the e-mail to',
          );
        await this.mail.send({ to: recipient, subject: action.subject, text: action.body });
        return;
      }
    }
  }

  private async recipient(kind: 'assignee' | 'owner', cardId: string, boardId: string): Promise<string | null> {
    if (kind === 'assignee') {
      const card = await this.prisma.card.findUnique({ where: { id: cardId }, select: { assigneeId: true } });
      if (!card?.assigneeId) return null;
      return (
        (await this.prisma.user.findUnique({ where: { id: card.assigneeId }, select: { email: true } }))?.email ?? null
      );
    }
    const owner = await this.prisma.boardMember.findFirst({
      where: { boardId, role: 'OWNER' },
      select: { user: { select: { email: true } } },
    });
    return owner?.user.email ?? null;
  }
}
