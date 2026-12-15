import { BoardRole, CustomFieldType, PrismaClient } from '@prisma/client';
import { hash } from 'argon2';
import { DEMO_PASSWORD } from '../src/demo/demo-accounts';
import { seedBulkCards } from './seed/bulk-cards';
import { seedShowcase } from './seed/showcase';

const prisma = new PrismaClient();

const USERS = [
  ['olivia.bennett@lanefold.test', 'Olivia Bennett'],
  ['andrew.collins@lanefold.test', 'Andrew Collins'],
  ['maria.brooks@lanefold.test', 'Maria Brooks'],
  ['thomas.miller@lanefold.test', 'Thomas Miller'],
  ['irene.turner@lanefold.test', 'Irene Turner'],
  ['oliver.kane@lanefold.test', 'Oliver Kane'],
  ['sophia.morgan@lanefold.test', 'Sophia Morgan'],
  ['daniel.carter@lanefold.test', 'Daniel Carter'],
  ['emma.walker@lanefold.test', 'Emma Walker'],
  ['liam.foster@lanefold.test', 'Liam Foster'],
] as const;

const RENAMED_FROM: Record<string, string> = {
  'olivia.bennett@lanefold.test': 'olena.shevchenko@lanefold.test',
  'andrew.collins@lanefold.test': 'andriy.kovalenko@lanefold.test',
  'maria.brooks@lanefold.test': 'maria.bondarenko@lanefold.test',
  'thomas.miller@lanefold.test': 'taras.melnyk@lanefold.test',
  'irene.turner@lanefold.test': 'iryna.tkachenko@lanefold.test',
  'oliver.kane@lanefold.test': 'oleh.kravchenko@lanefold.test',
  'sophia.morgan@lanefold.test': 'sofia.moroz@lanefold.test',
};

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
    name: 'Mobile release',
    owner: 1,
    members: [
      [0, 'EDITOR'],
      [2, 'EDITOR'],
      [7, 'VIEWER'],
    ],
    columns: [
      ['Backlog', null, false],
      ['In development', 5, false],
      ['QA', 4, false],
      ['Release candidate', 3, false],
      ['Shipped', null, true],
    ],
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    name: 'Support triage',
    owner: 2,
    members: [
      [0, 'EDITOR'],
      [3, 'EDITOR'],
      [4, 'EDITOR'],
      [5, 'VIEWER'],
      [8, 'EDITOR'],
      [9, 'EDITOR'],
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

const BOARD_LABELS: Record<string, readonly (readonly [string, string])[]> = {
  '00000000-0000-4000-8000-000000000002': [
    ['bug', '#dc2626'],
    ['feature', '#2563eb'],
    ['improvement', '#0891b2'],
    ['tech-debt', '#7c3aed'],
    ['design', '#db2777'],
    ['ios', '#334155'],
    ['android', '#16a34a'],
    ['store', '#ca8a04'],
  ],
  '00000000-0000-4000-8000-000000000003': [
    ['bug', '#dc2626'],
    ['customer', '#16a34a'],
    ['billing', '#ca8a04'],
    ['account', '#2563eb'],
    ['feature-request', '#7c3aed'],
  ],
};

async function seedUsers(): Promise<string[]> {
  const passwordHash = await hash(DEMO_PASSWORD);
  const ids: string[] = [];
  for (const [email, name] of USERS) {
    const legacy = RENAMED_FROM[email];
    if (legacy) await prisma.user.updateMany({ where: { email: legacy }, data: { email, name } });
    const user = await prisma.user.upsert({
      where: { email },
      update: { emailVerifiedAt: new Date() },
      create: { email, name, passwordHash, emailVerifiedAt: new Date() },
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

  const labels = board.id === BOARDS[0].id ? LABELS : (BOARD_LABELS[board.id] ?? LABELS.slice(0, 5));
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
  const showcase = await seedShowcase(prisma, userIds);
  process.stdout.write(`seed: ${showcase} hand-written cards added\n`);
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
