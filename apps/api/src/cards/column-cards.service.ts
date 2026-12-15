import { Injectable } from '@nestjs/common';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { dependencyCounts } from '../dependencies/dependency-counts';
import { toCardDto } from './card-mapper';
import { ColumnCardsDto } from './column-cards.dto';

export const COLUMN_PAGE_DEFAULT = 100;
export const COLUMN_PAGE_MAX = 300;

@Injectable()
export class ColumnCardsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(columnId: string, rawLimit: unknown, rawCursor: unknown): Promise<ColumnCardsDto> {
    const limit = rawLimit === undefined ? COLUMN_PAGE_DEFAULT : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > COLUMN_PAGE_MAX) {
      throw new AppException(400, 'VALIDATION_FAILED', `limit must be between 1 and ${COLUMN_PAGE_MAX}`);
    }
    const after = typeof rawCursor === 'string' && rawCursor.length > 0 ? decode(rawCursor) : undefined;
    const rows = await this.prisma.card.findMany({
      where: { columnId, archivedAt: null, ...(after === undefined ? {} : { position: { gt: after } }) },
      orderBy: { position: 'asc' },
      take: limit + 1,
      include: { labels: { select: { labelId: true } } },
    });
    const page = rows.slice(0, limit);
    const counts = await dependencyCounts(
      this.prisma,
      page.map((card) => card.id),
    );
    const last = page.at(-1);
    return {
      items: page.map((card) => toCardDto(card, counts.get(card.id))),
      nextCursor: rows.length > limit && last ? Buffer.from(last.position, 'utf8').toString('base64url') : null,
    };
  }
}

function decode(cursor: string): string {
  const position = Buffer.from(cursor, 'base64url').toString('utf8');
  if (position.length === 0 || position.length > 64)
    throw new AppException(400, 'INVALID_CURSOR', 'The page cursor is not valid');
  return position;
}
