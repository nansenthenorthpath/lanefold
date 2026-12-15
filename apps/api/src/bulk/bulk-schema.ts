import { PRIORITIES } from '@lanefold/shared';
import { z } from 'zod';

const uuid = z.string().uuid();

export const bulkActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('assign'), assigneeId: uuid.nullable() }),
  z.object({ type: z.literal('priority'), priority: z.enum(PRIORITIES) }),
  z.object({
    type: z.literal('labels'),
    add: z.array(uuid).max(30).default([]),
    remove: z.array(uuid).max(30).default([]),
  }),
  z.object({ type: z.literal('move'), columnId: uuid }),
  z.object({ type: z.literal('archive') }),
  z.object({ type: z.literal('restore') }),
]);

export const bulkSelectionSchema = z.union([
  z.object({ ids: z.array(uuid).min(1).max(100_000) }),
  z.object({ filter: z.record(z.string(), z.union([z.string(), z.array(z.string())])) }),
]);

export const bulkRequestSchema = z.object({ selection: bulkSelectionSchema, action: bulkActionSchema });

export type BulkAction = z.infer<typeof bulkActionSchema>;
export type BulkRequest = z.infer<typeof bulkRequestSchema>;

export const BACKGROUND_REASON_LABELS = [
  'WIP_LIMIT_REACHED',
  'BLOCKED_BY_OPEN_CARDS',
  'REFERENCE_INVALID',
  'UNCHANGED',
  'ARCHIVED',
  'ALREADY_ARCHIVED',
  'NOT_ARCHIVED',
  'NOT_FOUND',
  'ERROR',
] as const;
