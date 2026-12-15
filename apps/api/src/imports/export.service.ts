import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { once } from 'node:events';
import type { Response } from 'express';
import { stringify } from 'csv-stringify/sync';
import { PrismaService } from '../prisma/prisma.service';
import { SearchService } from '../search/search.service';
import { neutralise } from './row-parser';

const PAGE = 1000;

interface Row {
  id: string;
  external_id: string | null;
  title: string;
  description: string;
  column_name: string | null;
  assignee_email: string | null;
  priority: string;
  deadline: Date | null;
  labels: string | null;
  custom: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
  archived_at: Date | null;
}

@Injectable()
export class ExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly search: SearchService,
  ) {}

  async stream(boardId: string, filter: Record<string, unknown>, response: Response): Promise<void> {
    const where = await this.search.where(boardId, filter);
    const fields = await this.prisma.customField.findMany({ where: { boardId }, orderBy: { createdAt: 'asc' } });
    const header = [
      'id',
      'external_id',
      'title',
      'description',
      'column',
      'assignee',
      'priority',
      'deadline',
      'labels',
      ...fields.map((field) => `custom:${field.key}`),
      'created_at',
      'updated_at',
      'archived',
    ];

    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', 'attachment; filename="cards.csv"');
    response.setHeader('Cache-Control', 'no-store');
    await this.write(response, '\uFEFF' + stringify([header]));

    let after: string | null = null;
    for (;;) {
      if (response.destroyed) return;
      const paging: Prisma.Sql = after === null ? Prisma.empty : Prisma.sql`AND c.id > ${after}::uuid`;
      const rows: Row[] = await this.prisma.$queryRaw<Row[]>`
        SELECT c.id::text AS id, c.external_id, c.title, c.description, col.name AS column_name, u.email AS assignee_email,
               c.priority::text AS priority, c.deadline,
               (SELECT string_agg(l.name, '; ' ORDER BY l.name) FROM labels l WHERE l.id = ANY(c.label_ids)) AS labels,
               c.custom, c.created_at, c.updated_at, c.archived_at
        FROM cards c
          LEFT JOIN columns col ON col.id = c.column_id
          LEFT JOIN users u ON u.id = c.assignee_id
        ${where} ${paging}
        ORDER BY c.id
        LIMIT ${PAGE}`;
      if (rows.length === 0) break;
      const lines = rows.map((row) =>
        [
          row.id,
          row.external_id ?? '',
          row.title,
          row.description,
          row.column_name ?? '',
          row.assignee_email ?? '',
          row.priority,
          row.deadline?.toISOString() ?? '',
          row.labels ?? '',
          ...fields.map((field) => String(row.custom[field.key] ?? '')),
          row.created_at.toISOString(),
          row.updated_at.toISOString(),
          row.archived_at ? 'yes' : '',
        ].map((cell) => neutralise(String(cell))),
      );
      await this.write(response, stringify(lines));
      after = rows[rows.length - 1]?.id ?? null;
      if (rows.length < PAGE) break;
    }
    response.end();
  }

  private async write(response: Response, chunk: string): Promise<void> {
    if (!response.write(chunk)) await once(response, 'drain');
  }
}
