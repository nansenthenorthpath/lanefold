import type { BoardDetail, Card } from '../board/board-cache';

export interface FormValues {
  title: string;
  description: string;
  priority: string;
  assigneeId: string;
  deadline: string;
  labelIds: string[];
  custom: Record<string, string>;
}

export type CardPatch = {
  title?: string;
  description?: string;
  priority?: string;
  assigneeId?: string | null;
  deadline?: string | null;
  labelIds?: string[];
  custom?: Record<string, string | number | null>;
};

const pad = (value: number) => String(value).padStart(2, '0');

export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toFormValues(card: Card, board: BoardDetail): FormValues {
  const custom: Record<string, string> = {};
  for (const field of board.customFields) {
    const value = card.custom[field.key];
    custom[field.key] = value === undefined || value === null ? '' : String(value);
  }
  return {
    title: card.title,
    description: card.description,
    priority: card.priority,
    assigneeId: card.assigneeId ?? '',
    deadline: toLocalInput(card.deadline),
    labelIds: [...card.labelIds].sort(),
    custom,
  };
}

function typedCustom(type: string, raw: string): string | number | null {
  if (raw === '') return null;
  return type === 'NUMBER' ? Number(raw) : raw;
}

export function diffToPatch(card: Card, values: FormValues, board: BoardDetail): CardPatch {
  const patch: CardPatch = {};
  if (values.title.trim() !== card.title) patch.title = values.title.trim();
  if (values.description !== card.description) patch.description = values.description;
  if (values.priority !== card.priority) patch.priority = values.priority;
  const assignee = values.assigneeId === '' ? null : values.assigneeId;
  if (assignee !== card.assigneeId) patch.assigneeId = assignee;
  const deadline = fromLocalInput(values.deadline);
  const before = card.deadline ? new Date(card.deadline).getTime() : null;
  if ((deadline ? new Date(deadline).getTime() : null) !== before) patch.deadline = deadline;
  const labels = [...values.labelIds].sort();
  if (JSON.stringify(labels) !== JSON.stringify([...card.labelIds].sort())) patch.labelIds = labels;

  const custom: Record<string, string | number | null> = {};
  for (const field of board.customFields) {
    const next = typedCustom(field.type, values.custom[field.key] ?? '');
    const current = card.custom[field.key];
    if ((current ?? null) !== next) custom[field.key] = next;
  }
  if (Object.keys(custom).length > 0) patch.custom = custom;
  return patch;
}

export function isEmptyPatch(patch: CardPatch): boolean {
  return Object.keys(patch).length === 0;
}

export function conflictingFields(patch: CardPatch, base: Card, theirs: Card): string[] {
  const fields: string[] = [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if ('title' in patch && !same(base.title, theirs.title)) fields.push('title');
  if ('description' in patch && !same(base.description, theirs.description)) fields.push('description');
  if ('priority' in patch && !same(base.priority, theirs.priority)) fields.push('priority');
  if ('assigneeId' in patch && !same(base.assigneeId, theirs.assigneeId)) fields.push('assigneeId');
  if ('deadline' in patch && !same(base.deadline, theirs.deadline)) fields.push('deadline');
  if ('labelIds' in patch && !same([...base.labelIds].sort(), [...theirs.labelIds].sort())) fields.push('labelIds');
  for (const key of Object.keys(patch.custom ?? {})) {
    if (!same(base.custom[key] ?? null, theirs.custom[key] ?? null)) fields.push(`custom.${key}`);
  }
  return fields;
}
