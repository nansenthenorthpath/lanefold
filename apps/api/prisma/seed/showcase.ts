import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { keyBetween, spreadKeys } from '../../src/ordering/fractional-index';
import { MOBILE, ROADMAP, SUPPORT, type ShowBoard, type ShowCard } from './showcase-data';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const windowOf = (at: Date) => new Date(Math.floor(at.getTime() / 60_000) * 60_000);

export async function seedShowcase(prisma: PrismaClient, userIds: string[]): Promise<number> {
  let total = 0;
  for (const board of [ROADMAP, MOBILE, SUPPORT]) total += await seedBoardShowcase(prisma, userIds, board);
  return total;
}

async function seedBoardShowcase(prisma: PrismaClient, userIds: string[], show: ShowBoard): Promise<number> {
  const board = await prisma.board.findFirst({ where: { name: show.boardName } });
  if (!board) return 0;
  const first = show.cards[0];
  if (
    !first ||
    (await prisma.card.findFirst({ where: { boardId: board.id, externalId: first.key }, select: { id: true } }))
  )
    return 0;

  const now = Date.now();
  const columns = await prisma.column.findMany({ where: { boardId: board.id } });
  const byName = new Map(columns.map((column) => [column.name, column]));
  const labels = new Map(
    (await prisma.label.findMany({ where: { boardId: board.id } })).map((label) => [label.name, label.id]),
  );
  const user = (index: number) => {
    const id = userIds[index >= userIds.length ? index - 4 : index];
    if (!id) throw new Error(`Unknown user index ${index}`);
    return id;
  };

  const lowest = new Map<string, string | null>();
  for (const column of columns) {
    const row = await prisma.card.findFirst({
      where: { columnId: column.id },
      orderBy: { position: 'asc' },
      select: { position: true },
    });
    lowest.set(column.id, row?.position ?? null);
  }
  const load = new Map(columns.map((column) => [column.id, column.cardCount]));
  const fallback = columns.find((column) => column.wipLimit === null && !column.isDone) ?? columns[0];
  if (!fallback) return 0;

  const ids = new Map<string, string>();
  const placement = new Map<string, string>();
  for (const card of [...show.cards].reverse()) {
    let column = byName.get(card.column) ?? fallback;
    if (!card.archived && column.wipLimit !== null && (load.get(column.id) ?? 0) >= column.wipLimit) column = fallback;
    if (!card.archived) load.set(column.id, (load.get(column.id) ?? 0) + 1);
    placement.set(card.key, column.id);
    ids.set(card.key, randomUUID());
  }

  const positions = new Map<string, string>();
  for (const card of [...show.cards].reverse()) {
    const id = ids.get(card.key) as string;
    if (card.archived) {
      positions.set(card.key, `~${id}`);
      continue;
    }
    const columnId = placement.get(card.key) as string;
    const key = keyBetween(null, lowest.get(columnId) ?? null);
    lowest.set(columnId, key);
    positions.set(card.key, key);
  }

  for (const card of show.cards) {
    const id = ids.get(card.key) as string;
    const columnId = placement.get(card.key) as string;
    const createdAt = new Date(now - card.ageDays * DAY - 2 * HOUR);
    const updatedAt = new Date(now - Math.min(card.ageDays, 1 + (card.key.length % 5)) * DAY * 0.5);
    await prisma.card.create({
      data: {
        id,
        boardId: board.id,
        columnId,
        title: card.title,
        description: card.description ?? '',
        position: positions.get(card.key) as string,
        assigneeId: card.assignee === undefined ? null : user(card.assignee),
        priority: card.priority,
        deadline: card.due === undefined ? null : new Date(now + card.due * DAY),
        custom: (card.custom ?? {}) as object,
        externalId: card.key,
        createdBy: user(card.author),
        createdAt,
        updatedAt,
        archivedAt: card.archived ? new Date(now - 3 * DAY) : null,
      },
    });
    const labelIds = card.labels
      .map((name) => labels.get(name))
      .filter((value): value is string => value !== undefined);
    if (labelIds.length > 0)
      await prisma.cardLabel.createMany({
        data: labelIds.map((labelId) => ({ cardId: id, labelId, boardId: board.id })),
      });

    const checkKeys = spreadKeys(card.checklist?.length ?? 0);
    for (const [index, [text, done]] of (card.checklist ?? []).entries()) {
      await prisma.checklistItem.create({
        data: {
          cardId: id,
          boardId: board.id,
          text,
          done,
          position: checkKeys[index] as string,
          createdAt: new Date(createdAt.getTime() + (index + 1) * HOUR),
        },
      });
    }

    await writeHistory(
      prisma,
      board.id,
      card,
      id,
      byName,
      user,
      createdAt,
      now,
      columns.find((column) => column.id === columnId)?.name ?? card.column,
    );
    await writeComments(prisma, board.id, card, id, user, now);
  }

  for (const card of show.cards) {
    for (const blocker of card.blockedBy ?? []) {
      const blockerId = ids.get(blocker);
      const blockedId = ids.get(card.key);
      if (blockerId && blockedId)
        await prisma.cardDependency.create({
          data: { blockerId, blockedId, boardId: board.id, createdBy: user(card.author) },
        });
    }
  }

  const ownerId =
    (await prisma.boardMember.findFirst({ where: { boardId: board.id, role: 'OWNER' } }))?.userId ?? user(0);
  for (const rule of show.rules) {
    await prisma.automationRule.create({
      data: {
        boardId: board.id,
        name: rule.name,
        trigger: rule.trigger as object,
        conditions: (rule.conditions ?? []) as object[],
        actions: rule.actions as object[],
        createdBy: ownerId,
      },
    });
  }
  return show.cards.length;
}

async function writeHistory(
  prisma: PrismaClient,
  boardId: string,
  card: ShowCard,
  id: string,
  byName: Map<string, { id: string }>,
  user: (index: number) => string,
  createdAt: Date,
  now: number,
  finalColumn: string,
): Promise<void> {
  const entries: { kind: string; actor: string; at: Date; changes: object }[] = [
    { kind: 'created', actor: user(card.author), at: createdAt, changes: { title: { from: null, to: card.title } } },
  ];
  if (card.assignee !== undefined) {
    entries.push({
      kind: 'updated',
      actor: user(card.author),
      at: new Date(createdAt.getTime() + HOUR),
      changes: { assigneeId: { from: null, to: user(card.assignee) } },
    });
  }
  const path = card.path ?? [];
  const span = Math.max(now - createdAt.getTime() - 6 * HOUR, HOUR);
  for (let index = 1; index < path.length; index += 1) {
    const from = byName.get(path[index - 1] as string);
    const to = byName.get(path[index] as string);
    if (!from || !to) continue;
    entries.push({
      kind: 'moved',
      actor: user(card.assignee ?? card.author),
      at: new Date(createdAt.getTime() + 2 * HOUR + (span * index) / path.length),
      changes: { columnId: { from: from.id, to: to.id } },
    });
  }
  void finalColumn;
  if (card.archived) entries.push({ kind: 'archived', actor: user(0), at: new Date(now - 3 * DAY), changes: {} });
  await prisma.cardActivity.createMany({
    data: entries.map((entry) => ({
      cardId: id,
      boardId,
      actorId: entry.actor,
      kind: entry.kind,
      changes: entry.changes,
      createdAt: entry.at,
    })),
  });
}

async function writeComments(
  prisma: PrismaClient,
  boardId: string,
  card: ShowCard,
  id: string,
  user: (index: number) => string,
  now: number,
): Promise<void> {
  for (const [author, template, hoursAgo] of card.comments ?? []) {
    const mentioned = [...template.matchAll(/\{(\d+)\}/g)].map((match) => Number(match[1]));
    const body = template.replace(/\{(\d+)\}/g, (_all, index: string) => `<@${user(Number(index))}>`);
    const at = new Date(now - hoursAgo * HOUR);
    const comment = await prisma.comment.create({
      data: { cardId: id, boardId, authorId: user(author), body, createdAt: at },
    });
    for (const index of new Set(mentioned)) {
      await prisma.commentMention.create({ data: { commentId: comment.id, userId: user(index), boardId } });
      if (index === author) continue;
      await prisma.notification.create({
        data: {
          userId: user(index),
          boardId,
          cardId: id,
          kind: 'MENTION',
          actorId: user(author),
          windowStart: windowOf(at),
          summary: {
            cardTitle: card.title,
            commentId: comment.id,
            excerpt: template.replace(/\{\d+\}/g, '@').slice(0, 140),
          },
          createdAt: at,
          updatedAt: at,
          readAt: hoursAgo > 40 ? new Date(at.getTime() + 2 * HOUR) : null,
        },
      });
    }
  }
}
