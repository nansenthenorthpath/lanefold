import { PRIORITIES } from '@lanefold/shared';
import { z } from 'zod';

const uuid = z.string().uuid();

export const FIELDS = ['title', 'description', 'priority', 'assigneeId', 'deadline', 'labelIds', 'custom'] as const;

export const triggerSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('card.created') }),
  z.object({ type: z.literal('card.moved'), columnId: uuid.optional() }),
  z.object({ type: z.literal('card.field_changed'), field: z.enum(FIELDS).optional() }),
  z.object({ type: z.literal('deadline.reached') }),
]);

export const conditionSchema = z.union([
  z.object({ field: z.literal('priority'), op: z.enum(['is', 'isNot']), value: z.enum(PRIORITIES) }),
  z.object({ field: z.literal('label'), op: z.enum(['has', 'hasNot']), value: uuid }),
  z.object({ field: z.literal('assignee'), op: z.enum(['is', 'isNot']), value: uuid }),
  z.object({ field: z.literal('assignee'), op: z.enum(['isSet', 'isNotSet']) }),
  z.object({ field: z.literal('column'), op: z.enum(['is', 'isNot']), value: uuid }),
  z.object({ field: z.literal('inDoneColumn'), op: z.literal('is'), value: z.boolean() }),
  z.object({
    field: z.literal('custom'),
    key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    op: z.enum(['is', 'isNot']),
    value: z.union([z.string().max(200), z.number()]),
  }),
]);

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('assign'), assigneeId: uuid.nullable() }),
  z.object({ type: z.literal('priority'), priority: z.enum(PRIORITIES) }),
  z.object({ type: z.literal('addLabel'), labelId: uuid }),
  z.object({ type: z.literal('removeLabel'), labelId: uuid }),
  z.object({ type: z.literal('move'), columnId: uuid }),
  z.object({ type: z.literal('addChecklistItem'), text: z.string().trim().min(1).max(300) }),
  z.object({ type: z.literal('checkAllChecklist') }),
  z.object({ type: z.literal('comment'), body: z.string().trim().min(1).max(5000) }),
  z.object({
    type: z.literal('email'),
    to: z.enum(['assignee', 'owner']),
    subject: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(5000),
  }),
]);

export const ruleInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  enabled: z.boolean().default(true),
  trigger: triggerSchema,
  conditions: z.array(conditionSchema).max(20).default([]),
  actions: z.array(actionSchema).min(1).max(20),
});

export const rulePatchSchema = ruleInputSchema.partial();

export type Trigger = z.infer<typeof triggerSchema>;
export type Condition = z.infer<typeof conditionSchema>;
export type Action = z.infer<typeof actionSchema>;
export type RuleInput = z.infer<typeof ruleInputSchema>;

export const MAX_DEPTH = 5;
