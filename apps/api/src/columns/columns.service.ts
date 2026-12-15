import { Injectable } from '@nestjs/common';
import { BoardRole } from '@lanefold/shared';
import { Column } from '@prisma/client';
import { AppException } from '../common/errors/app-exception';
import { Tx, TransactionRunner } from '../prisma/transaction-runner';
import { ColumnDto } from '../boards/boards.dto';
import { columnPositionAfter } from './column-positions';
import { CreateColumnDto, UpdateColumnDto } from './columns.dto';

export function toColumnDto(column: Column): ColumnDto {
  return {
    id: column.id,
    name: column.name,
    position: column.position,
    wipLimit: column.wipLimit,
    cardCount: column.cardCount,
    isDone: column.isDone,
  };
}

async function lockBoardColumns(tx: Tx, boardId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM boards WHERE id = ${boardId}::uuid FOR NO KEY UPDATE`;
}

const OWNER_ONLY_DONE = new AppException(403, 'FORBIDDEN', 'Only the board owner can mark a column as completing');

@Injectable()
export class ColumnsService {
  constructor(private readonly transactions: TransactionRunner) {}

  create(boardId: string, role: BoardRole, dto: CreateColumnDto): Promise<ColumnDto> {
    if (dto.isDone !== undefined && role !== 'OWNER') throw OWNER_ONLY_DONE;
    return this.transactions.run(async (tx, events) => {
      await lockBoardColumns(tx, boardId);
      const position = await columnPositionAfter(tx, boardId, dto.afterId);
      const column = await tx.column.create({
        data: { boardId, name: dto.name, position, wipLimit: dto.wipLimit ?? null, isDone: dto.isDone ?? false },
      });
      const result = toColumnDto(column);
      events.emit({ type: 'column.created', boardId, data: { column: result } });
      return result;
    });
  }

  update(columnId: string, boardId: string, role: BoardRole, dto: UpdateColumnDto): Promise<ColumnDto> {
    if (dto.isDone !== undefined && role !== 'OWNER') throw OWNER_ONLY_DONE;
    if (dto.afterId === columnId)
      throw new AppException(400, 'VALIDATION_FAILED', 'A column cannot be placed after itself');
    return this.transactions.run(async (tx, events) => {
      await lockBoardColumns(tx, boardId);
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM columns WHERE id = ${columnId}::uuid FOR UPDATE`;
      const current = rows[0] ? await tx.column.findUnique({ where: { id: columnId } }) : null;
      if (!current) throw new AppException(404, 'NOT_FOUND', 'The column was not found');
      if (dto.wipLimit !== undefined && dto.wipLimit !== null && dto.wipLimit < current.cardCount) {
        throw new AppException(422, 'WIP_LIMIT_BELOW_COUNT', `The column already has ${current.cardCount} cards`, {
          cardCount: current.cardCount,
        });
      }
      const position =
        dto.afterId === undefined ? undefined : await columnPositionAfter(tx, boardId, dto.afterId, columnId);
      const updated = await tx.column.update({
        where: { id: columnId },
        data: { name: dto.name, wipLimit: dto.wipLimit, isDone: dto.isDone, position },
      });
      const result = toColumnDto(updated);
      events.emit({ type: 'column.updated', boardId, data: { column: result } });
      return result;
    });
  }

  remove(columnId: string): Promise<void> {
    return this.transactions.run(async (tx, events) => {
      const owner = await tx.column.findUnique({ where: { id: columnId }, select: { boardId: true } });
      if (owner) await lockBoardColumns(tx, owner.boardId);
      await tx.$queryRaw`SELECT id FROM columns WHERE id = ${columnId}::uuid FOR UPDATE`;
      const column = await tx.column.findUnique({
        where: { id: columnId },
        select: { boardId: true, cardCount: true },
      });
      if (!column) throw new AppException(404, 'NOT_FOUND', 'The column was not found');
      if (column.cardCount > 0) {
        throw new AppException(422, 'COLUMN_NOT_EMPTY', 'Move or archive the cards before deleting this column', {
          cardCount: column.cardCount,
        });
      }
      await tx.column.delete({ where: { id: columnId } });
      events.emit({ type: 'column.deleted', boardId: column.boardId, data: { columnId } });
    });
  }
}
