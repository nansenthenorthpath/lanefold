import type { PrismaService } from '../prisma/prisma.service';

export interface DependencyCounts {
  openBlockers: number;
  blocks: number;
}

export const NO_DEPENDENCIES: DependencyCounts = { openBlockers: 0, blocks: 0 };

type Db = Pick<PrismaService, '$queryRaw'>;

export async function dependencyCounts(db: Db, ids: string[]): Promise<Map<string, DependencyCounts>> {
  if (ids.length === 0) return new Map();
  const rows = await db.$queryRaw<{ id: string; open_blockers: bigint; blocks: bigint }[]>`
    SELECT c.id::text AS id,
      (SELECT count(*) FROM card_dependencies d
         JOIN cards b ON b.id = d.blocker_id
         LEFT JOIN columns col ON col.id = b.column_id
       WHERE d.blocked_id = c.id AND b.archived_at IS NULL AND COALESCE(col.is_done, false) = false) AS open_blockers,
      (SELECT count(*) FROM card_dependencies d WHERE d.blocker_id = c.id) AS blocks
    FROM unnest(${ids}::uuid[]) AS c(id)`;
  return new Map(rows.map((row) => [row.id, { openBlockers: Number(row.open_blockers), blocks: Number(row.blocks) }]));
}

export async function openBlockers(db: Db, cardId: string): Promise<{ id: string; title: string }[]> {
  return db.$queryRaw<{ id: string; title: string }[]>`
    SELECT b.id::text AS id, b.title
    FROM card_dependencies d
      JOIN cards b ON b.id = d.blocker_id
      LEFT JOIN columns col ON col.id = b.column_id
    WHERE d.blocked_id = ${cardId}::uuid AND b.archived_at IS NULL AND COALESCE(col.is_done, false) = false
    ORDER BY b.title`;
}
