import { BoardRole, CustomFieldType, PrismaClient } from '@prisma/client';
import { hash } from 'argon2';
import { seedBulkCards } from './seed/bulk-cards';

const prisma = new PrismaClient();

const DEMO_PASSWORD = 'Password123!';

const USERS = [
  ['olena.shevchenko@example.com', 'Олена Шевченко'],
  ['andriy.kovalenko@example.com', 'Андрій Коваленко'],
  ['maria.bondarenko@example.com', 'Марія Бондаренко'],
  ['taras.melnyk@example.com', 'Тарас Мельник'],
  ['iryna.tkachenko@example.com', 'Ірина Ткаченко'],
  ['oleh.kravchenko@example.com', 'Олег Кравченко'],
  ['sofia.moroz@example.com', 'Софія Мороз'],
  ['daniel.carter@example.com', 'Daniel Carter'],
  ['emma.walker@example.com', 'Emma Walker'],
  ['liam.foster@example.com', 'Liam Foster'],
] as const;

const COLUMN_POSITIONS = ['G', 'M', 'S', 'Y', 'e'] as const;

const BOARDS = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Product roadmap',
    owner: 0,
    members: [
      [1, 'EDITOR'],
      [2, 'EDITOR'],
      [3, 'EDITOR'],
      [4, 'VIEWER'],
      [5, 'EDITOR'],
      [6, 'VIEWER'],
      [7, 'EDITOR'],
      [8, 'EDITOR'],
      [9, 'VIEWER'],
    ],
    columns: [
      ['Backlog', null, false],
      ['To do', null, false],
      ['In progress', 6, false],
      ['Review', 4, false],
      ['Done', null, true],
    ],
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'Website redesign',
    owner: 1,
    members: [
      [0, 'EDITOR'],
      [2, 'EDITOR'],
      [7, 'VIEWER'],
    ],
    columns: [
      ['Ideas', null, false],
      ['Design', 5, false],
      ['Build', 5, false],
      ['Launched', null, true],
    ],
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    name: 'Support triage',
    owner: 2,
    members: [
      [0, 'EDITOR'],
      [3, 'EDITOR'],
      [8, 'EDITOR'],
      [9, 'VIEWER'],
    ],
    columns: [
      ['New', null, false],
      ['Investigating', 8, false],
      ['Waiting for customer', null, false],
      ['Resolved', null, true],
    ],
  },
] as const;

const LABELS = [
  ['bug', '#dc2626'],
  ['feature', '#2563eb'],
  ['improvement', '#0891b2'],
  ['tech-debt', '#7c3aed'],
  ['design', '#db2777'],
  ['frontend', '#0d9488'],
  ['backend', '#4f46e5'],
  ['security', '#b91c1c'],
  ['performance', '#ca8a04'],
  ['docs', '#64748b'],
  ['customer', '#16a34a'],
  ['blocked', '#ea580c'],
  ['in-progress', '#0284c7'],
  ['research', '#9333ea'],
  ['quick-win', '#65a30d'],
] as const;

async function seedUsers(): Promise<string[]> {
  const passwordHash = await hash(DEMO_PASSWORD);
  const ids: string[] = [];
  for (const [email, name] of USERS) {
    const user = await prisma.user.upsert({
      where: { email },
      update: {},
      create: { email, name, passwordHash },
    });
    ids.push(user.id);
  }
  return ids;
}

async function seedBoard(board: (typeof BOARDS)[number], userIds: string[]): Promise<void> {
  const existing = await prisma.board.findUnique({ where: { id: board.id } });
  if (existing) return;

  const ownerId = userIds[board.owner];
  if (!ownerId) throw new Error(`Unknown owner index ${board.owner}`);

  await prisma.board.create({ data: { id: board.id, name: board.name } });
  await prisma.boardMember.create({ data: { boardId: board.id, userId: ownerId, role: BoardRole.OWNER } });
  for (const [index, role] of board.members) {
    const userId = userIds[index];
    if (!userId) throw new Error(`Unknown member index ${index}`);
    await prisma.boardMember.create({ data: { boardId: board.id, userId, role } });
  }

  for (const [index, [name, wipLimit, isDone]] of board.columns.entries()) {
    const position = COLUMN_POSITIONS[index];
    if (!position) throw new Error('Too many seed columns');
    await prisma.column.create({ data: { boardId: board.id, name, position, wipLimit, isDone } });
  }

  const labels = board.id === BOARDS[0].id ? LABELS : LABELS.slice(0, 5);
  await prisma.label.createMany({ data: labels.map(([name, color]) => ({ boardId: board.id, name, color })) });
}

async function seedCustomFields(): Promise<void> {
  const [roadmap] = BOARDS;
  const fields = [
    { boardId: roadmap.id, key: 'story_points', name: 'Story points', type: CustomFieldType.NUMBER },
    {
      boardId: roadmap.id,
      key: 'team',
      name: 'Team',
      type: CustomFieldType.SELECT,
      options: ['Platform', 'Growth', 'Mobile', 'Data'],
    },
    { boardId: roadmap.id, key: 'release_date', name: 'Release date', type: CustomFieldType.DATE },
  ];
  for (const field of fields) {
    await prisma.customField.upsert({
      where: { boardId_key: { boardId: field.boardId, key: field.key } },
      update: {},
      create: field,
    });
  }
}

const CARD_COUNTS = [50000, 400, 300];

async function seedCards(userIds: string[]): Promise<number> {
  const requested = Number(process.env.SEED_CARDS ?? CARD_COUNTS[0]);
  let added = 0;
  for (const [index, board] of BOARDS.entries()) {
    const count = index === 0 ? requested : Math.min(CARD_COUNTS[index] ?? 0, requested);
    if (count <= 0) continue;
    const columns = await prisma.column.findMany({
      where: { boardId: board.id },
      select: { id: true, wipLimit: true },
    });
    const labels = await prisma.label.findMany({ where: { boardId: board.id }, select: { id: true } });
    const fields = await prisma.customField.findMany({ where: { boardId: board.id }, select: { key: true } });
    const memberIds = (
      await prisma.boardMember.findMany({ where: { boardId: board.id }, select: { userId: true } })
    ).map((member) => member.userId);
    added += await seedBulkCards(prisma, {
      boardId: board.id,
      count,
      columns,
      userIds: memberIds.length > 0 ? memberIds : userIds,
      labelIds: labels.map((label) => label.id),
      fields: new Set(fields.map((field) => field.key)),
      seed: index + 1,
    });
  }
  return added;
}

async function main(): Promise<void> {
  const userIds = await seedUsers();
  for (const board of BOARDS) await seedBoard(board, userIds);
  await seedCustomFields();
  const added = await seedCards(userIds);
  process.stdout.write(`seed: ${added} cards added\n`);
  process.stdout.write(
    `seed: ${userIds.length} users, ${BOARDS.length} boards ready (password for all: ${DEMO_PASSWORD})\n`,
  );
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`seed failed: ${String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
