import { Tx } from '../prisma/transaction-runner';

export async function findPath(tx: Tx, fromId: string, toId: string): Promise<string[] | null> {
  const rows = await tx.$queryRaw<{ path: string[] }[]>`
    WITH RECURSIVE walk(node, path) AS (
      SELECT d.blocked_id, ARRAY[d.blocker_id, d.blocked_id]
      FROM card_dependencies d
      WHERE d.blocker_id = ${fromId}::uuid
      UNION ALL
      SELECT d.blocked_id, walk.path || d.blocked_id
      FROM card_dependencies d
      JOIN walk ON d.blocker_id = walk.node
      WHERE NOT d.blocked_id = ANY(walk.path)
    )
    SELECT path::text[] AS path FROM walk WHERE node = ${toId}::uuid ORDER BY cardinality(path) LIMIT 1`;
  return rows[0]?.path ?? null;
}
