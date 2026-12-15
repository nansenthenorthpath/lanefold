import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Import } from '@prisma/client';
import type { Queue } from 'bullmq';
import { isUUID } from 'class-validator';
import { rm } from 'node:fs/promises';
import { z } from 'zod';
import type { Env } from '../config/env';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { countRows, readHeaderAndPreview } from './csv-source';
import { ImportDto, ImportErrorPageDto } from './imports.dto';

export const IMPORT_QUEUE = 'import';
export const MAX_ROWS = 100_000;
export const MAX_BYTES = 100 * 1024 * 1024;

const mappingSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  column: z.string().optional(),
  assignee: z.string().optional(),
  priority: z.string().optional(),
  deadline: z.string().optional(),
  labels: z.string().optional(),
  externalId: z.string().optional(),
  custom: z.record(z.string(), z.string()).optional(),
});

const startSchema = z.object({
  mapping: mappingSchema,
  updateExisting: z.boolean().default(false),
  defaultColumnId: z.string().uuid().optional(),
});

const percent = (row: Import) =>
  row.totalRows
    ? Math.min(100, Math.floor((row.processedRows / row.totalRows) * 100))
    : row.status === 'COMPLETED'
      ? 100
      : 0;

export function toDto(row: Import, preview: string[][] = []): ImportDto {
  return {
    id: row.id,
    filename: row.filename,
    status: row.status,
    headers: row.headers as string[],
    delimiter: row.delimiter,
    preview,
    totalRows: row.totalRows,
    processedRows: row.processedRows,
    created: row.createdCount,
    updated: row.updatedCount,
    unchanged: row.unchangedCount,
    failed: row.failedCount,
    percent: percent(row),
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

const encode = (id: bigint) => Buffer.from(id.toString(), 'utf8').toString('base64url');
const decode = (value: string): bigint => {
  try {
    return BigInt(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    throw new AppException(400, 'INVALID_CURSOR', 'The page cursor is not valid. Start from the first page');
  }
};

@Injectable()
export class ImportsService {
  readonly uploadDir: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
    @InjectQueue(IMPORT_QUEUE) private readonly queue: Queue,
  ) {
    this.uploadDir = config.get('UPLOAD_DIR', { infer: true });
  }

  async register(
    boardId: string,
    actorId: string,
    file: { originalname: string; path: string; size: number },
  ): Promise<ImportDto> {
    if (!/\.(csv|txt)$/i.test(file.originalname)) {
      await rm(file.path, { force: true });
      throw new AppException(422, 'UNSUPPORTED_FILE', 'Upload a .csv file');
    }
    const { delimiter, headers, preview } = await readHeaderAndPreview(file.path, 20).catch(async (error: unknown) => {
      await rm(file.path, { force: true });
      throw new AppException(
        422,
        'UNREADABLE_FILE',
        `The file could not be read as CSV: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    });
    if (headers.length === 0 || headers.every((header) => header === '')) {
      await rm(file.path, { force: true });
      throw new AppException(422, 'EMPTY_FILE', 'The file has no header row');
    }
    const row = await this.prisma.import.create({
      data: {
        boardId,
        actorId,
        filename: file.originalname.slice(0, 200),
        path: file.path,
        sizeBytes: file.size,
        delimiter,
        headers,
      },
    });
    return toDto(row, preview);
  }

  async get(importId: string): Promise<ImportDto> {
    const row = await this.prisma.import.findUnique({ where: { id: importId } });
    if (!row) throw new AppException(404, 'NOT_FOUND', 'The import was not found');
    if (row.status !== 'UPLOADED') return toDto(row);
    const { preview } = await readHeaderAndPreview(row.path, 20).catch(() => ({ preview: [] as string[][] }));
    return toDto(row, preview);
  }

  async start(importId: string, body: unknown): Promise<ImportDto> {
    const parsed = startSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppException(400, 'VALIDATION_FAILED', 'The mapping is not valid', {
        fields: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
      });
    }
    const row = await this.prisma.import.findUnique({ where: { id: importId } });
    if (!row) throw new AppException(404, 'NOT_FOUND', 'The import was not found');
    if (row.status !== 'UPLOADED')
      throw new AppException(409, 'IMPORT_ALREADY_STARTED', 'This import was already started');

    const { mapping, updateExisting, defaultColumnId } = parsed.data;
    const headers = new Set(row.headers as string[]);
    const used = [
      mapping.title,
      mapping.description,
      mapping.column,
      mapping.assignee,
      mapping.priority,
      mapping.deadline,
      mapping.labels,
      mapping.externalId,
      ...Object.values(mapping.custom ?? {}),
    ].filter((header): header is string => header !== undefined);
    const missing = used.filter((header) => !headers.has(header));
    if (missing.length > 0)
      throw new AppException(
        422,
        'MAPPING_INVALID',
        `The file has no column named ${missing.map((header) => `"${header}"`).join(', ')}`,
      );
    if (!mapping.column && !defaultColumnId)
      throw new AppException(422, 'MAPPING_INVALID', 'Map a column or choose a default column');
    if (updateExisting && !mapping.externalId)
      throw new AppException(422, 'MAPPING_INVALID', 'Updating existing cards needs a column with the external key');
    if (
      defaultColumnId &&
      !(await this.prisma.column.findFirst({
        where: { id: defaultColumnId, boardId: row.boardId },
        select: { id: true },
      }))
    ) {
      throw new AppException(422, 'REFERENCE_INVALID', 'The default column does not belong to this board');
    }
    for (const key of Object.keys(mapping.custom ?? {})) {
      if (!(await this.prisma.customField.findUnique({ where: { boardId_key: { boardId: row.boardId, key } } }))) {
        throw new AppException(422, 'REFERENCE_INVALID', `The board has no custom field "${key}"`);
      }
    }

    const total = await countRows(row.path, row.delimiter);
    if (total === 0) throw new AppException(422, 'EMPTY_FILE', 'The file has no data rows');
    if (total > MAX_ROWS)
      throw new AppException(422, 'TOO_MANY_ROWS', `The file has ${total} rows; the limit is ${MAX_ROWS}`);

    await this.prisma.import.update({
      where: { id: importId },
      data: { mapping, updateExisting, defaultColumnId: defaultColumnId ?? null, totalRows: total, status: 'QUEUED' },
    });
    try {
      await this.queue.add('run', { importId }, { jobId: importId });
    } catch {
      await this.prisma.import.update({
        where: { id: importId },
        data: { status: 'FAILED', error: 'The background queue is not available' },
      });
      throw new AppException(503, 'QUEUE_UNAVAILABLE', 'The background queue is not available. Try again in a moment');
    }
    return this.get(importId);
  }

  async cancel(importId: string, mode: 'keep' | 'rollback'): Promise<ImportDto> {
    const row = await this.prisma.import.findUnique({ where: { id: importId } });
    if (!row) throw new AppException(404, 'NOT_FOUND', 'The import was not found');
    if (['COMPLETED', 'FAILED', 'CANCELLED', 'ROLLED_BACK'].includes(row.status)) {
      throw new AppException(409, 'IMPORT_FINISHED', 'This import has already finished');
    }
    if (row.status === 'UPLOADED') {
      await rm(row.path, { force: true });
      await this.prisma.import.update({
        where: { id: importId },
        data: { status: 'CANCELLED', finishedAt: new Date() },
      });
    } else {
      await this.prisma.import.update({ where: { id: importId }, data: { cancelMode: mode } });
    }
    return this.get(importId);
  }

  async errors(importId: string, limit: number, cursor: string | undefined): Promise<ImportErrorPageDto> {
    const after = cursor ? decode(cursor) : BigInt(0);
    const rows = await this.prisma.importError.findMany({
      where: { importId, id: { gt: after } },
      orderBy: { id: 'asc' },
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        row: row.rowNumber,
        field: row.field,
        reason: row.reason,
        values: (row.raw as string[]).map(String),
      })),
      nextCursor: rows.length > limit && last ? encode(last.id) : null,
      total: await this.prisma.importError.count({ where: { importId } }),
    };
  }
}

export const isImportId = (value: string) => isUUID(value);
