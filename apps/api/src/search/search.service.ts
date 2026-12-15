import { Injectable } from '@nestjs/common';
import { PRIORITIES } from '@lanefold/shared';
import { Prisma } from '@prisma/client';
import { toCardDto } from '../cards/card-mapper';
import { dependencyCounts } from '../dependencies/dependency-counts';
import { AppException } from '../common/errors/app-exception';
import { Clock } from '../common/clock';
import { PrismaService } from '../prisma/prisma.service';
import { buildHighlight } from './highlight';
import { decodeCursor, encodeCursor } from './search-cursor';
import { parseSearchQuery, SearchFilters } from './search-query';
import { blockedJoin, conditions, joinWhere, scoreExpression, TsQueries, whereClauses } from './search-sql';
import { FacetsDto, FacetValueDto, SearchResultDto } from './search.dto';

interface PageRow {
  id: string;
  key: string;
}

@Injectable()
export class SearchService {
  private readonly tsqueryCache = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async search(boardId: string, raw: Record<string, unknown>): Promise<SearchResultDto> {
    const fields = await this.prisma.customField.findMany({ where: { boardId } });
    const filters = parseSearchQuery(raw, fields);
    const sort = filters.tokens.length > 0 ? 'relevance' : 'recent';
    const cursor = filters.cursor ? decodeCursor(filters.cursor) : undefined;
    if (cursor && cursor.sort !== sort)
      throw new AppException(400, 'INVALID_CURSOR', 'The page cursor does not match this search');
    const asOf = cursor?.asOf ?? this.clock.now().toISOString();
    const queries = await this.tsqueries(filters.tokens);

    const [rows, { total, facets }] = await Promise.all([
      this.page(boardId, filters, asOf, sort, queries, cursor),
      this.facets(boardId, filters, asOf, fields, queries),
    ]);

    const hasMore = rows.length > filters.limit;
    const pageRows = rows.slice(0, filters.limit);
    const cards = await this.prisma.card.findMany({
      where: { id: { in: pageRows.map((row) => row.id) } },
      include: { labels: { select: { labelId: true } } },
    });
    const counts = await dependencyCounts(
      this.prisma,
      cards.map((card) => card.id),
    );
    const byId = new Map(cards.map((card) => [card.id, card]));
    const items = pageRows.flatMap((row) => {
      const card = byId.get(row.id);
      return card
        ? [
            {
              card: toCardDto(card, counts.get(card.id)),
              highlight: buildHighlight(card.title, card.description, filters.tokens),
            },
          ]
        : [];
    });
    const last = pageRows.at(-1);
    return {
      items,
      total,
      facets,
      nextCursor: hasMore && last ? encodeCursor({ asOf, sort, key: last.key, id: last.id }) : null,
      asOf,
      sort,
    };
  }

  async where(boardId: string, raw: Record<string, unknown>): Promise<Prisma.Sql> {
    const fields = await this.prisma.customField.findMany({ where: { boardId } });
    const filters = parseSearchQuery(raw, fields);
    const queries = await this.tsqueries(filters.tokens);
    return joinWhere(whereClauses(boardId, filters, this.clock.now().toISOString(), queries));
  }

  async matchingIds(boardId: string, raw: Record<string, unknown>): Promise<string[]> {
    const fields = await this.prisma.customField.findMany({ where: { boardId } });
    const filters = parseSearchQuery(raw, fields);
    const queries = await this.tsqueries(filters.tokens);
    const where = joinWhere(whereClauses(boardId, filters, this.clock.now().toISOString(), queries));
    const rows = await this.prisma.$queryRaw<
      { id: string }[]
    >`SELECT c.id::text AS id FROM cards c ${where} ORDER BY c.id`;
    return rows.map((row) => row.id);
  }

  private async tsqueries(tokens: string[]): Promise<TsQueries> {
    const result = new Map<string, string>();
    for (const token of tokens) {
      let cached = this.tsqueryCache.get(token);
      if (cached === undefined) {
        const [row] = await this.prisma.$queryRaw<
          { q: string }[]
        >`SELECT plainto_tsquery('lanefold_search'::regconfig, ${token})::text AS q`;
        cached = row?.q ?? '';
        if (this.tsqueryCache.size > 5000) this.tsqueryCache.clear();
        this.tsqueryCache.set(token, cached);
      }
      result.set(token, cached);
    }
    return result;
  }

  private page(
    boardId: string,
    filters: SearchFilters,
    asOf: string,
    sort: 'relevance' | 'recent',
    queries: TsQueries,
    cursor?: ReturnType<typeof decodeCursor>,
  ): Promise<PageRow[]> {
    const where = joinWhere(whereClauses(boardId, filters, asOf, queries));
    const limit = filters.limit + 1;
    if (sort === 'recent') {
      const after = cursor
        ? Prisma.sql`AND (c.updated_at, c.id) < (${cursor.key}::timestamptz, ${cursor.id}::uuid)`
        : Prisma.empty;
      return this.prisma.$queryRaw<PageRow[]>`
        SELECT c.id, c.updated_at::text AS key FROM cards c ${where} ${after}
        ORDER BY c.updated_at DESC, c.id DESC LIMIT ${limit}`;
    }
    const score = scoreExpression(filters.tokens, queries);
    const after = cursor
      ? Prisma.sql`WHERE (m.score, m.id) < (${cursor.key}::float8, ${cursor.id}::uuid)`
      : Prisma.empty;
    return this.prisma.$queryRaw<PageRow[]>`
      WITH m AS (SELECT c.id, (${score})::float8 AS score FROM cards c ${where})
      SELECT m.id, m.score::text AS key FROM m ${after}
      ORDER BY m.score DESC, m.id DESC LIMIT ${limit}`;
  }

  private async facets(
    boardId: string,
    filters: SearchFilters,
    asOf: string,
    fields: { key: string; type: string; options: unknown }[],
    queries: TsQueries,
  ): Promise<{ total: number; facets: FacetsDto }> {
    const found = conditions(boardId, filters, asOf, queries);
    const selects = fields.filter((field) => field.type === 'SELECT');
    const checks: { bit: number; clause: Prisma.Sql }[] = [];
    const bits = { assignee: 1, priority: 2, label: 4, blocked: 16 };
    if (found.assignee) checks.push({ bit: bits.assignee, clause: found.assignee });
    if (found.priority) checks.push({ bit: bits.priority, clause: found.priority });
    if (found.label) checks.push({ bit: bits.label, clause: found.label });
    if (found.blocked) checks.push({ bit: bits.blocked, clause: found.blocked });
    const customBits = new Map<string, number>();
    found.custom.forEach((entry, index) => {
      const bit = 32 << index;
      customBits.set(entry.key, bit);
      checks.push({ bit, clause: entry.sql });
    });

    const failMask =
      checks.length === 0
        ? Prisma.sql`0`
        : Prisma.join(
            checks.map((check) => Prisma.sql`((NOT COALESCE((${check.clause}), false))::int * ${check.bit})`),
            ' + ',
          );
    const valueColumns = selects.map((field) => Prisma.sql`c.custom->>${field.key}`);
    const [{ exists: hasDependencies } = { exists: false }] = await this.prisma.$queryRaw<{ exists: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM card_dependencies WHERE board_id = ${boardId}::uuid) AS exists`;
    const blockedColumn = hasDependencies ? Prisma.sql`bl.blocked_id IS NOT NULL` : Prisma.sql`false`;
    const blockedFrom = hasDependencies ? blockedJoin(boardId) : Prisma.empty;
    const groupBy = Prisma.join(
      [
        Prisma.sql`1`,
        Prisma.sql`2`,
        ...valueColumns.map((_, index) => Prisma.raw(String(index + 3))),
        Prisma.raw(String(valueColumns.length + 3)),
      ],
      ', ',
    );
    const maskPosition = Prisma.raw(String(valueColumns.length + 4));

    const withoutLabel = [
      ...found.base,
      ...[found.assignee, found.priority, found.blocked].filter((c): c is Prisma.Sql => c !== undefined),
      ...found.custom.map((e) => e.sql),
    ];
    const [grouped, labelRows, members, labels] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT c.assignee_id AS assignee, c.priority AS priority,
               ${Prisma.join([...valueColumns.map((column, index) => Prisma.sql`${column} AS ${Prisma.raw(`v${index}`)}`), Prisma.sql`(${blockedColumn}) AS is_blocked`, Prisma.sql`(${failMask})::int AS fails`])},
               count(*) AS n
        FROM cards c ${blockedFrom} ${joinWhere(found.base)}
        GROUP BY ${groupBy}, ${maskPosition}`,
      this.prisma.$queryRaw<{ value: string; count: bigint }[]>`
        SELECT l::text AS value, count(*) AS count
        FROM cards c CROSS JOIN LATERAL unnest(c.label_ids) AS l ${joinWhere(withoutLabel)} GROUP BY 1`,
      this.prisma.boardMember.findMany({ where: { boardId }, select: { userId: true } }),
      this.prisma.label.findMany({ where: { boardId }, select: { id: true }, orderBy: { name: 'asc' } }),
    ]);

    const tally = (bit: number, valueOf: (row: Record<string, unknown>) => string | null) => {
      const result = new Map<string, number>();
      for (const row of grouped) {
        if ((Number(row.fails) & ~bit) !== 0) continue;
        const value = valueOf(row);
        if (value !== null) result.set(value, (result.get(value) ?? 0) + Number(row.n));
      }
      return result;
    };
    const fill = (known: string[], map: Map<string, number>): FacetValueDto[] =>
      known.map((value) => ({ value, count: map.get(value) ?? 0 }));

    const custom: Record<string, FacetValueDto[]> = {};
    selects.forEach((field, index) => {
      const options = Array.isArray(field.options) ? field.options.map(String) : [];
      custom[field.key] = fill(
        options,
        tally(customBits.get(field.key) ?? 0, (row) => (row[`v${index}`] as string | null) ?? null),
      );
    });
    const total = grouped.filter((row) => Number(row.fails) === 0).reduce((sum, row) => sum + Number(row.n), 0);
    return {
      total,
      facets: {
        assignee: fill(
          ['none', ...members.map((member) => member.userId)],
          tally(bits.assignee, (row) => (row.assignee as string | null) ?? 'none'),
        ),
        priority: fill(
          [...PRIORITIES],
          tally(bits.priority, (row) => row.priority as string),
        ),
        label: fill(
          labels.map((item) => item.id),
          new Map(labelRows.map((row) => [row.value, Number(row.count)])),
        ),
        blocked: fill(
          ['yes', 'no'],
          tally(bits.blocked, (row) => (row.is_blocked ? 'yes' : 'no')),
        ),
        custom,
      },
    };
  }
}
