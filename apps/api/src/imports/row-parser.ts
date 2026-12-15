import { PRIORITIES } from '@lanefold/shared';
import { validateCustomValues, type FieldDefinition } from '../cards/custom-values';

export interface Mapping {
  title?: string;
  description?: string;
  column?: string;
  assignee?: string;
  priority?: string;
  deadline?: string;
  labels?: string;
  externalId?: string;
  custom?: Record<string, string>;
}

export interface ParseContext {
  columnsByName: ReadonlyMap<string, string>;
  defaultColumnId: string | null;
  membersByKey: ReadonlyMap<string, string>;
  labelsByName: ReadonlyMap<string, string>;
  fields: FieldDefinition[];
}

export interface ParsedCard {
  title: string;
  description: string;
  columnId: string;
  assigneeId: string | null;
  priority: string;
  deadline: Date | null;
  labelIds: string[];
  externalId: string | null;
  custom: Record<string, string | number>;
}

export interface FieldError {
  field: string;
  reason: string;
}

export type RowResult = { ok: true; card: ParsedCard; touched: Set<string> } | { ok: false; errors: FieldError[] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseDeadline(value: string): Date | null {
  if (DATE.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseRow(record: Record<string, string>, mapping: Mapping, context: ParseContext): RowResult {
  const errors: FieldError[] = [];
  const touched = new Set<string>();
  const read = (header: string | undefined) => (header === undefined ? undefined : (record[header] ?? '').trim());

  const title = read(mapping.title) ?? '';
  if (title === '') errors.push({ field: 'title', reason: 'The title is empty' });
  else if (title.length > 300) errors.push({ field: 'title', reason: 'The title is longer than 300 characters' });

  const description = read(mapping.description);
  if (description !== undefined) touched.add('description');
  if (description !== undefined && description.length > 20000)
    errors.push({ field: 'description', reason: 'The description is longer than 20000 characters' });

  let columnId = context.defaultColumnId;
  const columnText = read(mapping.column);
  if (columnText !== undefined && columnText !== '') {
    const found = context.columnsByName.get(columnText.toLowerCase());
    if (found) columnId = found;
    else errors.push({ field: 'column', reason: `There is no column named "${columnText}"` });
    touched.add('column');
  }
  if (columnId === null && !errors.some((entry) => entry.field === 'column'))
    errors.push({ field: 'column', reason: 'No column was given and no default column is chosen' });

  let assigneeId: string | null = null;
  const assigneeText = read(mapping.assignee);
  if (assigneeText !== undefined) touched.add('assignee');
  if (assigneeText) {
    const found = context.membersByKey.get(assigneeText.toLowerCase());
    if (found) assigneeId = found;
    else errors.push({ field: 'assignee', reason: `"${assigneeText}" is not a member of this board` });
  }

  let priority = 'MEDIUM';
  const priorityText = read(mapping.priority);
  if (priorityText !== undefined) touched.add('priority');
  if (priorityText) {
    const upper = priorityText.toUpperCase();
    if ((PRIORITIES as readonly string[]).includes(upper)) priority = upper;
    else errors.push({ field: 'priority', reason: `"${priorityText}" is not one of ${PRIORITIES.join(', ')}` });
  }

  let deadline: Date | null = null;
  const deadlineText = read(mapping.deadline);
  if (deadlineText !== undefined) touched.add('deadline');
  if (deadlineText) {
    deadline = parseDeadline(deadlineText);
    if (!deadline) errors.push({ field: 'deadline', reason: `"${deadlineText}" is not a date like 2026-12-31` });
  }

  const labelIds: string[] = [];
  const labelsText = read(mapping.labels);
  if (labelsText !== undefined) touched.add('labels');
  if (labelsText) {
    for (const name of labelsText
      .split(/[,;]/)
      .map((part) => part.trim())
      .filter(Boolean)) {
      const found = context.labelsByName.get(name.toLowerCase());
      if (found) labelIds.push(found);
      else errors.push({ field: 'labels', reason: `There is no label named "${name}"` });
    }
  }

  const externalText = read(mapping.externalId);
  const externalId = externalText ? externalText.slice(0, 200) : null;

  const rawCustom: Record<string, unknown> = {};
  for (const [key, header] of Object.entries(mapping.custom ?? {})) {
    const text = read(header);
    if (text === undefined || text === '') continue;
    const definition = context.fields.find((field) => field.key === key);
    rawCustom[key] = definition?.type === 'NUMBER' ? (Number.isFinite(Number(text)) ? Number(text) : text) : text;
    touched.add(`custom.${key}`);
  }
  let custom: Record<string, string | number> = {};
  try {
    custom = Object.fromEntries(
      Object.entries(validateCustomValues(context.fields, rawCustom)).filter(([, value]) => value !== null),
    ) as Record<string, string | number>;
  } catch (error) {
    errors.push({ field: 'custom', reason: error instanceof Error ? error.message : 'A custom value is not valid' });
  }

  if (errors.length > 0 || columnId === null) return { ok: false, errors };
  return {
    ok: true,
    touched,
    card: {
      title,
      description: description ?? '',
      columnId,
      assigneeId,
      priority,
      deadline,
      labelIds: [...new Set(labelIds)],
      externalId,
      custom,
    },
  };
}

export function detectDelimiter(headerLine: string): string {
  const best = [',', ';', '\t']
    .map((delimiter) => ({ delimiter, count: headerLine.split(delimiter).length - 1 }))
    .sort((a, b) => b.count - a.count)[0];
  return best && best.count > 0 ? best.delimiter : ',';
}

export function neutralise(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}
