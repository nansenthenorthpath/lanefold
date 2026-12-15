import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../common/clock';
import { currentContext } from '../common/request-context';
import { RedisService } from '../redis/redis.service';
import { BoardEvent, EVENTS_CHANNEL, PublishedEvent } from './events';

@Injectable()
export class RealtimeBus {
  private readonly logger = new Logger(RealtimeBus.name);

  constructor(
    private readonly redis: RedisService,
    private readonly clock: Clock,
  ) {}

  async publish(events: BoardEvent[]): Promise<void> {
    const originClientId = currentContext()?.clientId ?? null;
    for (const event of events) {
      const message: PublishedEvent = { ...event, originClientId, at: this.clock.now().toISOString() };
      try {
        await this.redis.publisher.publish(EVENTS_CHANNEL, JSON.stringify(message));
      } catch (error) {
        this.logger.warn(`Could not publish ${event.type}: ${String(error)}`);
      }
    }
  }
}
