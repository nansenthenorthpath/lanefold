import { Prisma } from '@prisma/client';
import { SearchFilters } from './search-query';

export type FacetGroup =
  { kind: 'assignee' } | { kind: 'priority' } | { kind: 'label' } | { kind: 'custom'; key: string };

const TRIGRAM_MIN_LENGTH = 4;

export type TsQueries = ReadonlyMap<string, string>;

const tsquery = (queries: TsQueries, token: string) => Prisma.sql`${queries.get(token) ?? ''}::tsquery`;

function tokenMatches(tokens: string[], queries: TsQueries): Prisma.Sql[] {
  return tokens.map((token) =>
    token.length >= TRIGRAM_MIN_LENGTH
      ? Prisma.sql`(c.search_vector @@ ${tsquery(queries, token)} OR c.search_text %> ${token})`
      : Prisma.sql`c.search_vector @@ ${tsquery(queries, token)}`,
  );
}

export function scoreExpression(tokens: string[], queries: TsQueries): Prisma.Sql {
  const parts = tokens.map(
    (token) => Prisma.sql`(
      CASE WHEN c.search_vector @@ ${tsquery(queries, token)}
        THEN 1 + ts_rank(c.search_vector, ${tsquery(queries, token)})
        ELSE word_similarity(${token}, lower(c.title))
      END
    )`,
  );
  return Prisma.join(parts, ' + ');
}

function customCondition(filter: SearchFilters['custom'][number]): Prisma.Sql {
  if (filter.kind === 'values') {
    const options = filter.values.map(
      (value) => Prisma.sql`c.custom @> ${JSON.stringify({ [filter.key]: value })}::jsonb`,
    );
    return Prisma.sql`(${Prisma.join(options, ' OR ')})`;
  }
  const bounds: Prisma.Sql[] = [];
  const numeric =
    filter.min !== undefined && !Number.isNaN(Number(filter.min))
      ? true
      : filter.max !== undefined && !Number.isNaN(Number(filter.max));
  const expression = numeric ? Prisma.sql`(c.custom->>${filter.key})::numeric` : Prisma.sql`c.custom->>${filter.key}`;
  if (filter.min !== undefined)
    bounds.push(
      numeric ? Prisma.sql`${expression} >= ${Number(filter.min)}` : Prisma.sql`${expression} >= ${filter.min}`,
    );
  if (filter.max !== undefined)
    bounds.push(
      numeric ? Prisma.sql`${expression} <= ${Number(filter.max)}` : Prisma.sql`${expression} <= ${filter.max}`,
    );
  return Prisma.sql`(c.custom ? ${filter.key} AND ${Prisma.join(bounds, ' AND ')})`;
}

export const blockedExpression = (boardId: string): Prisma.Sql => Prisma.sql`c.id IN (
  SELECT d.blocked_id FROM card_dependencies d
    JOIN cards b ON b.id = d.blocker_id
    LEFT JOIN columns col ON col.id = b.column_id
  WHERE d.board_id = ${boardId}::uuid AND b.archived_at IS NULL AND COALESCE(col.is_done, false) = false)`;

export const blockedJoin = (boardId: string): Prisma.Sql => Prisma.sql`LEFT JOIN (
  SELECT DISTINCT d.blocked_id FROM card_dependencies d
    JOIN cards b ON b.id = d.blocker_id
    LEFT JOIN columns col ON col.id = b.column_id
  WHERE d.board_id = ${boardId}::uuid AND b.archived_at IS NULL AND COALESCE(col.is_done, false) = false) bl
  ON bl.blocked_id = c.id`;

export interface Conditions {
  base: Prisma.Sql[];
  assignee?: Prisma.Sql;
  priority?: Prisma.Sql;
  label?: Prisma.Sql;
  blocked?: Prisma.Sql;
  custom: { key: string; sql: Prisma.Sql }[];
}

export function conditions(boardId: string, filters: SearchFilters, asOf: string, queries: TsQueries): Conditions {
  const base: Prisma.Sql[] = [
    Prisma.sql`c.board_id = ${boardId}::uuid`,
    Prisma.sql`c.created_at <= ${asOf}::timestamptz`,
  ];
  if (!filters.includeArchived) base.push(Prisma.sql`c.archived_at IS NULL`);
  base.push(...tokenMatches(filters.tokens, queries));
  if (filters.checklistOpen) base.push(Prisma.sql`c.checklist_done < c.checklist_total`);
  if (filters.deadlineFrom) base.push(Prisma.sql`c.deadline >= ${filters.deadlineFrom}::timestamptz`);
  if (filters.deadlineTo) {
    const end = /^\d{4}-\d{2}-\d{2}$/.test(filters.deadlineTo)
      ? `${filters.deadlineTo}T23:59:59.999Z`
      : filters.deadlineTo;
    base.push(Prisma.sql`c.deadline <= ${end}::timestamptz`);
  }

  const result: Conditions = {
    base,
    custom: filters.custom.map((filter) => ({ key: filter.key, sql: customCondition(filter) })),
  };
  if (filters.assignees.length > 0) {
    const ids = filters.assignees.filter((value) => value !== 'none');
    const parts: Prisma.Sql[] = [];
    if (ids.length > 0) parts.push(Prisma.sql`c.assignee_id = ANY(${ids}::uuid[])`);
    if (filters.assignees.includes('none')) parts.push(Prisma.sql`c.assignee_id IS NULL`);
    result.assignee = Prisma.sql`(${Prisma.join(parts, ' OR ')})`;
  }
  if (filters.priorities.length > 0)
    result.priority = Prisma.sql`c.priority = ANY(${filters.priorities}::card_priority[])`;
  if (filters.labelIds.length > 0) {
    result.label = Prisma.sql`c.label_ids && ${filters.labelIds}::uuid[]`;
  }
  const wanted = new Set(filters.blocked);
  if (wanted.size === 1)
    result.blocked = wanted.has('yes') ? blockedExpression(boardId) : Prisma.sql`NOT (${blockedExpression(boardId)})`;
  return result;
}

export function whereClauses(boardId: string, filters: SearchFilters, asOf: string, queries: TsQueries): Prisma.Sql[] {
  const found = conditions(boardId, filters, asOf, queries);
  return [
    ...found.base,
    ...[found.assignee, found.priority, found.label, found.blocked].filter(
      (clause): clause is Prisma.Sql => clause !== undefined,
    ),
    ...found.custom.map((entry) => entry.sql),
  ];
}

export function joinWhere(clauses: Prisma.Sql[]): Prisma.Sql {
  return Prisma.sql`WHERE ${Prisma.join(clauses, ' AND ')}`;
}
