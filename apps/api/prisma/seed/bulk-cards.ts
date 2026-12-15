import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { spreadKeys } from '../../src/ordering/fractional-index';
import { ENGLISH, Phrases, UKRAINIAN } from './phrases';

const BATCH = 2000;
const PRIORITY_WEIGHTS: [string, number][] = [
  ['LOW', 0.25],
  ['MEDIUM', 0.45],
  ['HIGH', 0.2],
  ['URGENT', 0.1],
];
const TEAMS = ['Platform', 'Growth', 'Mobile', 'Data'];
const DAY = 86_400_000;

function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

interface Target {
  boardId: string;
  count: number;
  columns: { id: string; wipLimit: number | null }[];
  userIds: string[];
  labelIds: string[];
  fields: Set<string>;
  seed: number;
}

export async function seedBulkCards(prisma: PrismaClient, target: Target): Promise<number> {
  const existing = await prisma.card.count({ where: { boardId: target.boardId } });
  const missing = target.count - existing;
  if (missing <= 0) return 0;

  const random = generator(target.seed + existing);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const now = Date.now();

  const open = target.columns.filter((column) => column.wipLimit === null);
  const capped = target.columns.filter((column) => column.wipLimit !== null);
  const room = new Map(capped.map((column) => [column.id, (column.wipLimit ?? 0) - 1]));
  const perColumn = new Map(target.columns.map((column) => [column.id, 0]));
  const keys = spreadKeys(Math.ceil(missing / Math.max(open.length, 1)) + 10);

  for (let start = 0; start < missing; start += BATCH) {
    const size = Math.min(BATCH, missing - start);
    const rows = {
      ids: [] as string[],
      columns: [] as string[],
      titles: [] as string[],
      descriptions: [] as string[],
      positions: [] as string[],
      assignees: [] as (string | null)[],
      priorities: [] as string[],
      deadlines: [] as (string | null)[],
      custom: [] as string[],
      created: [] as string[],
      updated: [] as string[],
      archived: [] as (string | null)[],
    };
    const links: { cardId: string; labelId: string }[] = [];

    for (let index = 0; index < size; index += 1) {
      const phrases: Phrases = random() < 0.55 ? UKRAINIAN : ENGLISH;
      const title = `${pick(phrases.verbs)} ${pick(phrases.objects)}${random() < 0.6 ? ` ${pick(phrases.contexts)}` : ''}`;
      const description =
        random() < 0.85 ? `${pick(phrases.details)}${random() < 0.5 ? ` ${pick(phrases.details)}` : ''}` : '';

      let column = pick(open);
      const cappedWithRoom = capped.filter((candidate) => (room.get(candidate.id) ?? 0) > 0);
      if (cappedWithRoom.length > 0 && random() < 0.0005) {
        column = pick(cappedWithRoom);
        room.set(column.id, (room.get(column.id) ?? 0) - 1);
      }
      const slot = perColumn.get(column.id) ?? 0;
      perColumn.set(column.id, slot + 1);

      const createdAt = now - Math.floor(random() * 365 * DAY);
      const updatedAt = createdAt + Math.floor(random() * (now - createdAt));
      const id = randomUUID();
      const labelCount = random() < 0.3 ? 0 : 1 + Math.floor(random() * 3);
      for (const labelId of new Set(Array.from({ length: labelCount }, () => pick(target.labelIds)))) {
        links.push({ cardId: id, labelId });
      }

      let priority = 'MEDIUM';
      let roll = random();
      for (const [name, weight] of PRIORITY_WEIGHTS) {
        if (roll < weight) {
          priority = name;
          break;
        }
        roll -= weight;
      }

      const custom: Record<string, unknown> = {};
      if (target.fields.has('story_points') && random() < 0.7) custom.story_points = pick([1, 2, 3, 5, 8, 13]);
      if (target.fields.has('team') && random() < 0.7) custom.team = pick(TEAMS);
      if (target.fields.has('release_date') && random() < 0.4) {
        custom.release_date = new Date(now + Math.floor((random() - 0.3) * 120 * DAY)).toISOString().slice(0, 10);
      }

      rows.ids.push(id);
      rows.columns.push(column.id);
      rows.titles.push(title);
      rows.descriptions.push(description);
      rows.positions.push(keys[slot] ?? `z${slot}`);
      rows.assignees.push(random() < 0.15 ? null : pick(target.userIds));
      rows.priorities.push(priority);
      rows.deadlines.push(
        random() < 0.4 ? new Date(now + Math.floor((random() - 0.4) * 180 * DAY)).toISOString() : null,
      );
      rows.custom.push(JSON.stringify(custom));
      rows.created.push(new Date(createdAt).toISOString());
      rows.updated.push(new Date(updatedAt).toISOString());
      rows.archived.push(random() < 0.03 ? new Date(updatedAt).toISOString() : null);
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO cards (id, board_id, column_id, title, description, position, assignee_id, priority, deadline, custom, created_at, updated_at, archived_at)
        SELECT d.id::uuid, ${target.boardId}::uuid, d.column_id::uuid, d.title, d.description, d.position, d.assignee_id::uuid,
               d.priority::card_priority, d.deadline::timestamptz, d.custom::jsonb, d.created_at::timestamptz, d.updated_at::timestamptz,
               d.archived_at::timestamptz
        FROM unnest(
          ${rows.ids}::text[], ${rows.columns}::text[], ${rows.titles}::text[], ${rows.descriptions}::text[], ${rows.positions}::text[],
          ${rows.assignees}::text[], ${rows.priorities}::text[], ${rows.deadlines}::text[], ${rows.custom}::text[],
          ${rows.created}::text[], ${rows.updated}::text[], ${rows.archived}::text[]
        ) AS d(id, column_id, title, description, position, assignee_id, priority, deadline, custom, created_at, updated_at, archived_at)`;
      if (links.length > 0) {
        await tx.$executeRawUnsafe('ALTER TABLE card_labels DISABLE TRIGGER card_labels_sync');
        await tx.$executeRaw`
          INSERT INTO card_labels (card_id, label_id, board_id)
          SELECT l.card_id::uuid, l.label_id::uuid, ${target.boardId}::uuid
          FROM unnest(${links.map((link) => link.cardId)}::text[], ${links.map((link) => link.labelId)}::text[]) AS l(card_id, label_id)`;
        await tx.$executeRaw`
          UPDATE cards SET label_ids = grouped.ids
          FROM (SELECT card_id, array_agg(label_id ORDER BY label_id) AS ids FROM card_labels
                WHERE card_id = ANY(${links.map((link) => link.cardId)}::uuid[]) GROUP BY card_id) AS grouped
          WHERE cards.id = grouped.card_id`;
        await tx.$executeRawUnsafe('ALTER TABLE card_labels ENABLE TRIGGER card_labels_sync');
      }
    });
  }

  await prisma.$executeRawUnsafe('VACUUM (ANALYZE) cards');
  await prisma.$executeRawUnsafe('VACUUM (ANALYZE) card_labels');
  return missing;
}
