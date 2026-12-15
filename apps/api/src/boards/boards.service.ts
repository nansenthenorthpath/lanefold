import { Injectable } from '@nestjs/common';
import { BoardRole } from '@lanefold/shared';
import { AppException } from '../common/errors/app-exception';
import { columnPositionAfter } from '../columns/column-positions';
import { toColumnDto } from '../columns/columns.service';
import { PrismaService } from '../prisma/prisma.service';
import { Tx, TransactionRunner } from '../prisma/transaction-runner';
import { BoardDetailDto, BoardSummaryDto, MemberDto, NewColumnDto } from './boards.dto';

const DEFAULT_COLUMNS = [
  { name: 'To do', isDone: false },
  { name: 'In progress', isDone: false },
  { name: 'Done', isDone: true },
];

@Injectable()
export class BoardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionRunner,
  ) {}

  async list(userId: string): Promise<BoardSummaryDto[]> {
    const memberships = await this.prisma.boardMember.findMany({
      where: { userId },
      include: {
        board: { include: { _count: { select: { members: true } }, columns: { orderBy: { position: 'asc' } } } },
      },
      orderBy: { board: { name: 'asc' } },
    });
    const ids = memberships.map((member) => member.boardId);
    const activity = await this.prisma.$queryRaw<{ board_id: string; last: Date }[]>`
      SELECT board_id::text AS board_id, max(updated_at) AS last FROM cards WHERE board_id = ANY(${ids}::uuid[]) GROUP BY board_id`;
    const lastByBoard = new Map(activity.map((row) => [row.board_id, row.last]));
    return memberships.map((member) => {
      const columns = member.board.columns.map((column) => ({
        name: column.name,
        cardCount: column.cardCount,
        wipLimit: column.wipLimit,
        isDone: column.isDone,
      }));
      return {
        id: member.board.id,
        name: member.board.name,
        role: member.role,
        memberCount: member.board._count.members,
        columns,
        cardCount: columns.reduce((sum, column) => sum + column.cardCount, 0),
        wipAlert: columns.some((column) => column.wipLimit !== null && column.cardCount >= column.wipLimit),
        lastActivityAt: lastByBoard.get(member.board.id)?.toISOString() ?? null,
      };
    });
  }

  create(userId: string, name: string, startingColumns?: NewColumnDto[]): Promise<BoardSummaryDto> {
    return this.transactions.run(async (tx) => {
      const board = await tx.board.create({ data: { name } });
      await tx.boardMember.create({ data: { boardId: board.id, userId, role: 'OWNER' } });
      let previous: string | null | undefined;
      const plan =
        startingColumns && startingColumns.length > 0
          ? startingColumns.map((column) => ({
              name: column.name,
              isDone: column.isDone ?? false,
              wipLimit: column.wipLimit ?? null,
            }))
          : DEFAULT_COLUMNS.map((column) => ({ ...column, wipLimit: null }));
      for (const column of plan) {
        const position = await columnPositionAfter(tx, board.id, previous === undefined ? undefined : previous);
        const created = await tx.column.create({ data: { boardId: board.id, position, ...column } });
        previous = created.id;
      }
      const columns = DEFAULT_COLUMNS.map((column) => ({
        name: column.name,
        cardCount: 0,
        wipLimit: null,
        isDone: column.isDone,
      }));
      return {
        id: board.id,
        name: board.name,
        role: 'OWNER',
        memberCount: 1,
        columns,
        cardCount: 0,
        wipAlert: false,
        lastActivityAt: null,
      };
    });
  }

  async detail(boardId: string, role: BoardRole): Promise<BoardDetailDto> {
    const board = await this.prisma.board.findUnique({
      where: { id: boardId },
      include: {
        columns: { orderBy: { position: 'asc' } },
        members: { include: { user: true }, orderBy: { user: { name: 'asc' } } },
        labels: { orderBy: { name: 'asc' } },
        customFields: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!board) throw new AppException(404, 'NOT_FOUND', 'The board was not found');
    return {
      id: board.id,
      name: board.name,
      role,
      columns: board.columns.map(toColumnDto),
      members: board.members.map((member) => toMemberDto(member.user, member.role)),
      labels: board.labels.map((label) => ({ id: label.id, name: label.name, color: label.color })),
      customFields: board.customFields.map((field) => ({
        id: field.id,
        key: field.key,
        name: field.name,
        type: field.type,
        options: Array.isArray(field.options) ? field.options.map(String) : null,
      })),
    };
  }

  rename(boardId: string, name: string): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      await tx.board.update({ where: { id: boardId }, data: { name, updatedAt: new Date() } });
      events.emit({ type: 'board.updated', boardId, data: { name } });
    });
  }

  remove(boardId: string): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      await tx.board.delete({ where: { id: boardId } });
      events.emit({ type: 'board.deleted', boardId, data: {} });
    });
  }

  addMember(boardId: string, email: string, role: 'EDITOR' | 'VIEWER'): Promise<MemberDto> {
    return this.transactions.run(async (tx, events) => {
      const user = await tx.user.findUnique({ where: { email } });
      if (!user) throw new AppException(404, 'USER_NOT_FOUND', 'No account uses this e-mail address');
      await tx.boardMember.create({ data: { boardId, userId: user.id, role } });
      const member = toMemberDto(user, role);
      events.emit({ type: 'member.added', boardId, data: { member } });
      return member;
    });
  }

  changeRole(boardId: string, userId: string, role: 'EDITOR' | 'VIEWER'): Promise<MemberDto> {
    return this.transactions.run(async (tx, events) => {
      const member = await this.requireMember(tx, boardId, userId);
      if (member.role === 'OWNER') throw new AppException(422, 'OWNER_IMMUTABLE', 'The owner role cannot be changed');
      const updated = await tx.boardMember.update({
        where: { boardId_userId: { boardId, userId } },
        data: { role },
        include: { user: true },
      });
      const result = toMemberDto(updated.user, updated.role);
      events.emit({ type: 'member.updated', boardId, data: { member: result } });
      return result;
    });
  }

  removeMember(boardId: string, userId: string): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      const member = await this.requireMember(tx, boardId, userId);
      if (member.role === 'OWNER') throw new AppException(422, 'OWNER_IMMUTABLE', 'The owner cannot leave the board');
      await tx.boardMember.delete({ where: { boardId_userId: { boardId, userId } } });
      events.emit({ type: 'member.removed', boardId, data: { userId } });
    });
  }

  private async requireMember(tx: Tx, boardId: string, userId: string) {
    const member = await tx.boardMember.findUnique({ where: { boardId_userId: { boardId, userId } } });
    if (!member) throw new AppException(404, 'NOT_FOUND', 'The member was not found');
    return member;
  }
}

function toMemberDto(user: { id: string; name: string; email: string }, role: string): MemberDto {
  return { userId: user.id, name: user.name, email: user.email, role };
}
