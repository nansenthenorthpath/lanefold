import { Injectable } from '@nestjs/common';
import { AutomationRule, Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';
import { z } from 'zod';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { Action, Condition, RuleInput, Trigger, ruleInputSchema, rulePatchSchema } from './automation-schema';
import { RuleDto, RunDto, RunPageDto } from './automation-rules.dto';

const toRule = (rule: AutomationRule): RuleDto => ({
  id: rule.id,
  name: rule.name,
  enabled: rule.enabled,
  trigger: rule.trigger as Record<string, unknown>,
  conditions: rule.conditions as Record<string, unknown>[],
  actions: rule.actions as Record<string, unknown>[],
  createdAt: rule.createdAt.toISOString(),
  updatedAt: rule.updatedAt.toISOString(),
});

const encode = (at: string, id: string) => Buffer.from(JSON.stringify({ at, id }), 'utf8').toString('base64url');

function decode(value: string): { at: string; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as { at?: unknown; id?: unknown };
    if (
      typeof parsed.at === 'string' &&
      typeof parsed.id === 'string' &&
      isUUID(parsed.id) &&
      !Number.isNaN(Date.parse(parsed.at))
    )
      return { at: parsed.at, id: parsed.id };
  } catch {
    // reported below
  }
  throw new AppException(400, 'INVALID_CURSOR', 'The page cursor is not valid. Start from the first page');
}

function validation(error: z.ZodError): AppException {
  return new AppException(400, 'VALIDATION_FAILED', 'The rule is not valid', {
    fields: error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
  });
}

@Injectable()
export class AutomationRulesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(boardId: string): Promise<RuleDto[]> {
    const rules = await this.prisma.automationRule.findMany({
      where: { boardId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rules.map(toRule);
  }

  async create(boardId: string, actorId: string, body: unknown): Promise<RuleDto> {
    const parsed = ruleInputSchema.safeParse(body);
    if (!parsed.success) throw validation(parsed.error);
    await this.checkReferences(boardId, parsed.data);
    const rule = await this.prisma.automationRule.create({
      data: {
        boardId,
        name: parsed.data.name,
        enabled: parsed.data.enabled,
        trigger: parsed.data.trigger,
        conditions: parsed.data.conditions,
        actions: parsed.data.actions,
        createdBy: actorId,
      },
    });
    return toRule(rule);
  }

  async update(ruleId: string, body: unknown): Promise<RuleDto> {
    const parsed = rulePatchSchema.safeParse(body);
    if (!parsed.success) throw validation(parsed.error);
    const current = await this.prisma.automationRule.findUnique({ where: { id: ruleId } });
    if (!current) throw new AppException(404, 'NOT_FOUND', 'The rule was not found');
    await this.checkReferences(current.boardId, parsed.data);
    const rule = await this.prisma.automationRule.update({
      where: { id: ruleId },
      data: {
        ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
        ...(parsed.data.enabled === undefined ? {} : { enabled: parsed.data.enabled }),
        ...(parsed.data.trigger === undefined ? {} : { trigger: parsed.data.trigger }),
        ...(parsed.data.conditions === undefined ? {} : { conditions: parsed.data.conditions }),
        ...(parsed.data.actions === undefined ? {} : { actions: parsed.data.actions }),
        updatedAt: new Date(),
      },
    });
    return toRule(rule);
  }

  async remove(ruleId: string): Promise<void> {
    await this.prisma.automationRule.delete({ where: { id: ruleId } });
  }

  async runs(
    boardId: string,
    query: { ruleId?: string; status?: string; limit: number; cursor?: string },
  ): Promise<RunPageDto> {
    const after = query.cursor ? decode(query.cursor) : null;
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        rule_id: string | null;
        rule_name: string;
        card_id: string | null;
        card_title: string | null;
        trigger_type: string;
        status: string;
        depth: number;
        error: string | null;
        results: Record<string, unknown>[];
        created_at: Date;
        finished_at: Date | null;
        created_text: string;
      }[]
    >`
      SELECT id::text AS id, rule_id::text AS rule_id, rule_name, card_id::text AS card_id, card_title, trigger_type, status::text AS status,
             depth, error, results, created_at, finished_at, created_at::text AS created_text
      FROM automation_runs
      WHERE board_id = ${boardId}::uuid
        AND (${query.ruleId ?? null}::uuid IS NULL OR rule_id = ${query.ruleId ?? null}::uuid)
        AND (${query.status ?? null}::text IS NULL OR status::text = ${query.status ?? null}::text)
        AND (${after === null}::boolean OR (created_at, id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
      ORDER BY created_at DESC, id DESC
      LIMIT ${query.limit + 1}`;
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    const items: RunDto[] = page.map((row) => ({
      id: row.id,
      ruleId: row.rule_id,
      ruleName: row.rule_name,
      cardId: row.card_id,
      cardTitle: row.card_title,
      triggerType: row.trigger_type,
      status: row.status,
      depth: row.depth,
      error: row.error,
      results: row.results,
      createdAt: row.created_at.toISOString(),
      finishedAt: row.finished_at?.toISOString() ?? null,
    }));
    return { items, nextCursor: rows.length > query.limit && last ? encode(last.created_text, last.id) : null };
  }

  private async checkReferences(
    boardId: string,
    input: Partial<{ trigger: Trigger; conditions: Condition[]; actions: Action[] }>,
  ): Promise<void> {
    const columns = new Set<string>();
    const labels = new Set<string>();
    const users = new Set<string>();
    if (input.trigger?.type === 'card.moved' && input.trigger.columnId) columns.add(input.trigger.columnId);
    for (const condition of input.conditions ?? []) {
      if (condition.field === 'column') columns.add(condition.value);
      if (condition.field === 'label') labels.add(condition.value);
      if (condition.field === 'assignee' && 'value' in condition) users.add(condition.value);
    }
    for (const action of input.actions ?? []) {
      if (action.type === 'move') columns.add(action.columnId);
      if (action.type === 'addLabel' || action.type === 'removeLabel') labels.add(action.labelId);
      if (action.type === 'assign' && action.assigneeId) users.add(action.assigneeId);
    }
    const invalid = () =>
      new AppException(422, 'REFERENCE_INVALID', 'A column, label or person in the rule does not belong to this board');
    if (
      columns.size > 0 &&
      (await this.prisma.column.count({ where: { boardId, id: { in: [...columns] } } })) !== columns.size
    )
      throw invalid();
    if (
      labels.size > 0 &&
      (await this.prisma.label.count({ where: { boardId, id: { in: [...labels] } } })) !== labels.size
    )
      throw invalid();
    if (
      users.size > 0 &&
      (await this.prisma.boardMember.count({ where: { boardId, userId: { in: [...users] } } })) !== users.size
    )
      throw invalid();
  }
}

export type { RuleInput, Prisma };
