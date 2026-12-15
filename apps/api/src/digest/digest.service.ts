import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { Clock } from '../common/clock';
import type { Env } from '../config/env';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { DigestData, isEmpty, renderDigest, type Locale } from './digest-content';
import { localDay, nextDigestAt } from './digest-schedule';

const LATE_AFTER_MS = 12 * 3_600_000;

interface Claim {
  id: string;
  name: string;
  email: string;
  locale: Locale;
  zone: string;
  scheduled: Date;
  late: boolean;
}

@Injectable()
export class DigestService {
  private readonly logger = new Logger(DigestService.name);
  private readonly appUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly clock: Clock,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get('APP_URL', { infer: true });
  }

  async sweep(): Promise<{ sent: number; empty: number; skipped: number }> {
    const totals = { sent: 0, empty: 0, skipped: 0 };
    for (let round = 0; round < 1000; round += 1) {
      const claim = await this.claim();
      if (claim === 'none') break;
      if (claim === 'scheduled') continue;
      const outcome = await this.deliver(claim);
      totals[outcome] += 1;
    }
    return totals;
  }

  private async claim(): Promise<Claim | 'scheduled' | 'none'> {
    const now = this.clock.now();
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          name: string;
          email: string;
          locale: string;
          time_zone: string;
          next_digest_at: Date | null;
          next_digest_zone: string | null;
        }[]
      >`SELECT id::text AS id, name, email, locale, time_zone, next_digest_at, next_digest_zone
        FROM users
        WHERE digest_enabled AND (next_digest_at IS NULL OR next_digest_at <= ${now})
        ORDER BY next_digest_at NULLS FIRST, id
        LIMIT 1
        FOR UPDATE SKIP LOCKED`;
      const user = rows[0];
      if (!user) return 'none';

      if (!user.next_digest_at) {
        await tx.user.update({
          where: { id: user.id },
          data: { nextDigestAt: nextDigestAt(now, user.time_zone), nextDigestZone: user.time_zone },
        });
        return 'scheduled';
      }

      const zone = user.next_digest_zone ?? user.time_zone;
      const scheduled = user.next_digest_at;
      const late = now.getTime() - scheduled.getTime() > LATE_AFTER_MS;
      await tx.user.update({
        where: { id: user.id },
        data: {
          nextDigestAt: nextDigestAt(new Date(Math.max(now.getTime(), scheduled.getTime())), user.time_zone),
          nextDigestZone: user.time_zone,
        },
      });
      const date = localDay(scheduled, zone).date;
      const inserted = await tx.$executeRaw`
        INSERT INTO digest_log (user_id, local_date, time_zone, status)
        VALUES (${user.id}::uuid, ${date}::date, ${zone}, ${late ? 'SKIPPED' : 'EMPTY'}::digest_status)
        ON CONFLICT (user_id, local_date) DO NOTHING`;
      if (inserted === 0 || late) return 'scheduled';
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        locale: user.locale === 'en' ? 'en' : 'uk',
        zone,
        scheduled,
        late,
      };
    });
  }

  private async deliver(claim: Claim): Promise<'sent' | 'empty' | 'skipped'> {
    const date = localDay(claim.scheduled, claim.zone).date;
    const where = { userId_localDate: { userId: claim.id, localDate: new Date(`${date}T00:00:00Z`) } };
    try {
      const data = await this.collect(claim);
      const counts = { dueToday: data.dueToday.length, overdue: data.overdue.length, mentions: data.mentions.length };
      if (isEmpty(data)) return 'empty';
      const message = renderDigest(data, claim.locale, claim.zone, this.appUrl);
      await this.mail.send({ to: claim.email, ...message });
      await this.prisma.digestLog.update({ where, data: { status: 'SENT', ...counts } });
      return 'sent';
    } catch (error) {
      this.logger.error(`Digest for ${claim.id} failed: ${String(error)}`);
      await this.prisma.digestLog.update({
        where,
        data: { status: 'FAILED', error: String(error instanceof Error ? error.message : error).slice(0, 500) },
      });
      return 'skipped';
    }
  }

  private async collect(claim: Claim): Promise<DigestData> {
    const day = localDay(claim.scheduled, claim.zone);
    const since = new Date(claim.scheduled.getTime() - 86_400_000);
    const cards = (range: Prisma.Sql) => this.prisma.$queryRaw<
      { id: string; board_id: string; board_name: string; title: string; deadline: Date }[]
    >`
      SELECT c.id::text AS id, c.board_id::text AS board_id, b.name AS board_name, c.title, c.deadline
      FROM cards c
        JOIN columns col ON col.id = c.column_id
        JOIN boards b ON b.id = c.board_id
      WHERE c.assignee_id = ${claim.id}::uuid AND c.archived_at IS NULL AND NOT col.is_done AND c.deadline IS NOT NULL AND ${range}
      ORDER BY c.deadline, c.id`;
    const [dueToday, overdue, mentions] = await Promise.all([
      cards(Prisma.sql`c.deadline >= ${day.start} AND c.deadline < ${day.end}`),
      cards(Prisma.sql`c.deadline < ${day.start}`),
      this.prisma.$queryRaw<
        { card_id: string; board_id: string; board_name: string; card_title: string; author: string; body: string }[]
      >`
        SELECT c.id::text AS card_id, c.board_id::text AS board_id, b.name AS board_name, c.title AS card_title, u.name AS author, m.body
        FROM comment_mentions cm
          JOIN comments m ON m.id = cm.comment_id
          JOIN cards c ON c.id = m.card_id
          JOIN boards b ON b.id = c.board_id
          JOIN users u ON u.id = m.author_id
        WHERE cm.user_id = ${claim.id}::uuid AND m.created_at > ${since} AND m.created_at <= ${claim.scheduled}
          AND m.author_id IS DISTINCT FROM ${claim.id}::uuid AND c.archived_at IS NULL
        ORDER BY m.created_at DESC`,
    ]);
    const map = (row: (typeof dueToday)[number]) => ({
      id: row.id,
      boardId: row.board_id,
      boardName: row.board_name,
      title: row.title,
      deadline: row.deadline,
    });
    return {
      name: claim.name,
      dueToday: dueToday.map(map),
      overdue: overdue.map(map),
      mentions: mentions.map((row) => ({
        cardId: row.card_id,
        boardId: row.board_id,
        boardName: row.board_name,
        cardTitle: row.card_title,
        author: row.author,
        excerpt: row.body
          .replace(/<@[0-9a-f-]{36}>/g, '@…')
          .replace(/\s+/g, ' ')
          .slice(0, 140),
      })),
    };
  }
}
