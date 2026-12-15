import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock';
import { PrismaService } from '../prisma/prisma.service';
import { AutomationService } from './automation.service';

const LOOKBACK_DAYS = 7;
const STALE_QUEUED_SECONDS = 30;
const STALE_RUNNING_MINUTES = 10;

@Injectable()
export class AutomationScheduler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly automation: AutomationService,
    private readonly clock: Clock,
  ) {}

  async sweep(): Promise<{ created: number; requeued: number }> {
    const now = this.clock.now();
    const since = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000);
    const created = await this.prisma.$queryRaw<{ id: string }[]>`
      INSERT INTO automation_runs (rule_id, board_id, card_id, card_title, rule_name, rule, trigger_type, event_key, depth)
      SELECT r.id, r.board_id, c.id, c.title, r.name,
             jsonb_build_object('name', r.name, 'trigger', r.trigger, 'conditions', r.conditions, 'actions', r.actions),
             'deadline.reached',
             'deadline:' || c.id::text || ':' || to_char(c.deadline AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
             0
      FROM automation_rules r
        JOIN cards c ON c.board_id = r.board_id
      WHERE r.enabled AND r.trigger ->> 'type' = 'deadline.reached'
        AND c.archived_at IS NULL AND c.deadline IS NOT NULL
        AND c.deadline <= ${now} AND c.deadline > ${since}
      ON CONFLICT (rule_id, event_key) DO NOTHING
      RETURNING id::text AS id`;

    await this.prisma.$executeRaw`
      UPDATE automation_runs SET status = 'QUEUED'
      WHERE status = 'RUNNING' AND started_at < ${new Date(now.getTime() - STALE_RUNNING_MINUTES * 60_000)}`;
    const stale = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM automation_runs
      WHERE status = 'QUEUED' AND created_at < ${new Date(now.getTime() - STALE_QUEUED_SECONDS * 1000)}
      LIMIT 500`;

    const ids = [...new Set([...created.map((row) => row.id), ...stale.map((row) => row.id)])];
    await this.automation.enqueue(ids);
    return { created: created.length, requeued: stale.length };
  }
}
