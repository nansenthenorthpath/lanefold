import { PRIORITIES } from '@lanefold/shared';
import { isUUID } from 'class-validator';
import { AppException } from '../common/errors/app-exception';
import type { FieldDefinition } from '../cards/custom-values';

export type CustomFilter =
  { key: string; kind: 'values'; values: string[] } | { key: string; kind: 'range'; min?: string; max?: string };

export interface SearchFilters {
  q: string;
  tokens: string[];
  assignees: string[];
  priorities: string[];
  labelIds: string[];
  blocked: string[];
  checklistOpen: boolean;
  deadlineFrom?: string;
  deadlineTo?: string;
  custom: CustomFilter[];
  includeArchived: boolean;
  limit: number;
  cursor?: string;
}

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;
const MAX_TOKENS = 8;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function tokenize(q: string): string[] {
  const words = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words)].filter((word) => word.length >= 2).slice(0, MAX_TOKENS);
}

function list(value: unknown): string[] {
  const parts = Array.isArray(value) ? value : [value];
  return parts
    .filter((part): part is string => typeof part === 'string')
    .flatMap((part) => part.split(','))
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function invalid(field: string, message: string): AppException {
  return new AppException(400, 'VALIDATION_FAILED', 'The search parameters are not valid', {
    fields: [{ field, message }],
  });
}

function single(raw: Record<string, unknown>, key: string): string | undefined {
  const [first] = list(raw[key]);
  return first;
}

function dateParam(raw: Record<string, unknown>, key: string): string | undefined {
  const value = single(raw, key);
  if (value === undefined) return undefined;
  if (!DATE_ONLY.test(value) && Number.isNaN(Date.parse(value))) throw invalid(key, 'must be a date');
  return value;
}

export function parseSearchQuery(raw: Record<string, unknown>, fields: FieldDefinition[]): SearchFilters {
  const q = (single(raw, 'q') ?? '').slice(0, 200);

  const assignees = list(raw.assignee);
  for (const id of assignees) if (id !== 'none' && !isUUID(id)) throw invalid('assignee', 'must be user ids or "none"');

  const priorities = list(raw.priority);
  for (const value of priorities) {
    if (!(PRIORITIES as readonly string[]).includes(value)) throw invalid('priority', `unknown priority "${value}"`);
  }

  const labelIds = list(raw.label);
  for (const id of labelIds) if (!isUUID(id)) throw invalid('label', 'must be label ids');

  const blocked = list(raw.blocked);
  for (const value of blocked) if (value !== 'yes' && value !== 'no') throw invalid('blocked', 'must be "yes" or "no"');

  const custom: CustomFilter[] = [];
  for (const field of fields) {
    const base = `cf.${field.key}`;
    if (field.type === 'SELECT' || field.type === 'TEXT') {
      const values = list(raw[base]);
      if (values.length > 0) custom.push({ key: field.key, kind: 'values', values });
    } else {
      const [lowKey, highKey] = field.type === 'NUMBER' ? ['min', 'max'] : ['from', 'to'];
      const min = single(raw, `${base}.${lowKey}`);
      const max = single(raw, `${base}.${highKey}`);
      for (const [name, value] of [
        [lowKey, min],
        [highKey, max],
      ] as const) {
        if (value === undefined) continue;
        const ok = field.type === 'NUMBER' ? Number.isFinite(Number(value)) : DATE_ONLY.test(value);
        if (!ok)
          throw invalid(
            `${base}.${name}`,
            field.type === 'NUMBER' ? 'must be a number' : 'must be a date like 2026-12-31',
          );
      }
      if (min !== undefined || max !== undefined) custom.push({ key: field.key, kind: 'range', min, max });
    }
  }
  const known = new Set(fields.map((field) => `cf.${field.key}`));
  for (const key of Object.keys(raw)) {
    if (!key.startsWith('cf.')) continue;
    const base = key.replace(/\.(min|max|from|to)$/, '');
    if (!known.has(key) && !known.has(base)) throw invalid(key, 'is not a custom field of this board');
  }

  const limitValue = single(raw, 'limit');
  const limit = limitValue === undefined ? DEFAULT_LIMIT : Number(limitValue);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)
    throw invalid('limit', `must be between 1 and ${MAX_LIMIT}`);

  return {
    q,
    tokens: tokenize(q),
    assignees,
    priorities,
    labelIds,
    blocked,
    checklistOpen: single(raw, 'checklist') === 'open',
    deadlineFrom: dateParam(raw, 'deadlineFrom'),
    deadlineTo: dateParam(raw, 'deadlineTo'),
    custom,
    includeArchived: single(raw, 'archived') === 'true',
    limit,
    cursor: single(raw, 'cursor'),
  };
}
