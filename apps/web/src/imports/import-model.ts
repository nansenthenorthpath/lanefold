export const FIELDS = [
  'title',
  'description',
  'column',
  'assignee',
  'priority',
  'deadline',
  'labels',
  'externalId',
] as const;
export type Field = (typeof FIELDS)[number];

const HINTS: Record<Field, string[]> = {
  title: ['title', 'name', 'summary', 'task', 'назва', 'заголовок'],
  description: ['description', 'details', 'body', 'опис'],
  column: ['column', 'status', 'state', 'list', 'колонка', 'статус'],
  assignee: ['assignee', 'owner', 'assigned', 'виконавець', 'відповідальний'],
  priority: ['priority', 'пріоритет'],
  deadline: ['deadline', 'due', 'due date', 'дедлайн', 'термін'],
  labels: ['labels', 'tags', 'label', 'мітки', 'теги'],
  externalId: ['key', 'id', 'external id', 'ключ'],
};

export function guessMapping(headers: string[]): Partial<Record<Field, string>> {
  const result: Partial<Record<Field, string>> = {};
  const taken = new Set<string>();
  for (const field of FIELDS) {
    const match = headers.find((header) => !taken.has(header) && HINTS[field].includes(header.trim().toLowerCase()));
    if (match) {
      result[field] = match;
      taken.add(match);
    }
  }
  return result;
}

export interface MappingInput {
  fields: Partial<Record<Field, string>>;
  custom: Record<string, string>;
}

export function buildMapping({ fields, custom }: MappingInput): Record<string, unknown> {
  const mapping: Record<string, unknown> = {};
  for (const field of FIELDS) {
    const header = fields[field];
    if (header) mapping[field] = header;
  }
  const entries = Object.entries(custom).filter(([, header]) => header);
  if (entries.length > 0) mapping.custom = Object.fromEntries(entries);
  return mapping;
}

export function problems(
  input: MappingInput,
  defaultColumn: string,
  updateExisting: boolean,
): ('title' | 'column' | 'key')[] {
  const list: ('title' | 'column' | 'key')[] = [];
  if (!input.fields.title) list.push('title');
  if (!input.fields.column && !defaultColumn) list.push('column');
  if (updateExisting && !input.fields.externalId) list.push('key');
  return list;
}
