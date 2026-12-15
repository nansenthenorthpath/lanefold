import { BoardRole } from '@prisma/client';
import { hash } from 'argon2';
import { PrismaService } from '../../src/prisma/prisma.service';

export const PASSWORD = 'Password123!';

let counter = 0;
const next = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

export async function createUser(prisma: PrismaService, name = 'Test User') {
  return prisma.user.create({
    data: { email: `u-${next()}@lanefold.test`, name, passwordHash: await hash(PASSWORD), emailVerifiedAt: new Date() },
  });
}

export async function createBoard(
  prisma: PrismaService,
  members: { userId: string; role: BoardRole }[],
  name = 'Test board',
) {
  const board = await prisma.board.create({ data: { name } });
  await prisma.boardMember.createMany({ data: members.map((member) => ({ boardId: board.id, ...member })) });
  return board;
}
