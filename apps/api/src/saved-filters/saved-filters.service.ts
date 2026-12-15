import { Injectable } from '@nestjs/common';
import { Prisma, SavedFilter } from '@prisma/client';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSavedFilterDto, SAVED_FILTER_LIMIT, SavedFilterDto, UpdateSavedFilterDto } from './saved-filters.dto';

const NOT_FOUND = new AppException(404, 'NOT_FOUND', 'The requested item was not found');
const TAKEN = new AppException(409, 'SAVED_FILTER_NAME_TAKEN', 'You already have a saved filter with this name');

function toDto(row: SavedFilter): SavedFilterDto {
  return {
    id: row.id,
    boardId: row.boardId,
    name: row.name,
    query: row.query as Record<string, string>,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class SavedFiltersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(boardId: string, userId: string): Promise<SavedFilterDto[]> {
    const rows = await this.prisma.savedFilter.findMany({
      where: { boardId, userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toDto);
  }

  async create(boardId: string, userId: string, dto: CreateSavedFilterDto): Promise<SavedFilterDto> {
    const count = await this.prisma.savedFilter.count({ where: { boardId, userId } });
    if (count >= SAVED_FILTER_LIMIT) {
      throw new AppException(
        422,
        'SAVED_FILTER_LIMIT',
        `You can keep at most ${SAVED_FILTER_LIMIT} saved filters per board`,
      );
    }
    try {
      const row = await this.prisma.savedFilter.create({
        data: { boardId, userId, name: dto.name, query: dto.query },
      });
      return toDto(row);
    } catch (error) {
      throw this.translate(error);
    }
  }

  async update(id: string, userId: string, dto: UpdateSavedFilterDto): Promise<SavedFilterDto> {
    await this.owned(id, userId);
    try {
      const row = await this.prisma.savedFilter.update({
        where: { id },
        data: {
          ...(dto.name === undefined ? {} : { name: dto.name }),
          ...(dto.query === undefined ? {} : { query: dto.query }),
          updatedAt: new Date(),
        },
      });
      return toDto(row);
    } catch (error) {
      throw this.translate(error);
    }
  }

  async remove(id: string, userId: string): Promise<void> {
    await this.owned(id, userId);
    await this.prisma.savedFilter.deleteMany({ where: { id, userId } });
  }

  private async owned(id: string, userId: string): Promise<void> {
    const row = await this.prisma.savedFilter.findFirst({ where: { id, userId }, select: { id: true } });
    if (!row) throw NOT_FOUND;
  }

  private translate(error: unknown): unknown {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') return TAKEN;
      if (error.code === 'P2025') return NOT_FOUND;
    }
    return error;
  }
}
