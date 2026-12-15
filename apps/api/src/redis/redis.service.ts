import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { Env } from '../config/env';

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly publisher: Redis;
  private readonly url: string;
  private readonly extra: Redis[] = [];

  constructor(config: ConfigService<Env, true>) {
    this.url = config.get('REDIS_URL', { infer: true });
    this.publisher = new Redis(this.url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false });
    this.publisher.on('error', () => undefined);
  }

  subscriber(): Redis {
    const connection = new Redis(this.url, { maxRetriesPerRequest: null });
    connection.on('error', () => undefined);
    this.extra.push(connection);
    return connection;
  }

  async onModuleDestroy(): Promise<void> {
    for (const connection of [this.publisher, ...this.extra]) {
      if (connection.status === 'ready') await connection.quit().catch(() => undefined);
      else connection.disconnect();
    }
  }
}
