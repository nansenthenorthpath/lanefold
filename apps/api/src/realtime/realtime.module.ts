import { Global, Module } from '@nestjs/common';
import { RedisModule } from '../redis/redis.module';
import { RealtimeBus } from './realtime-bus';
import { PresenceService } from './presence.service';
import { RealtimeServer } from './realtime.server';

@Global()
@Module({ imports: [RedisModule], providers: [RealtimeBus], exports: [RealtimeBus] })
export class RealtimeModule {}

@Module({ providers: [RealtimeServer, PresenceService] })
export class RealtimeServerModule {}
