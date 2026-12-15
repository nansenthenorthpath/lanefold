import { Global, Module } from '@nestjs/common';
import { RedisModule } from '../redis/redis.module';
import { RealtimeBus } from './realtime-bus';
import { RealtimeServer } from './realtime.server';

@Global()
@Module({ imports: [RedisModule], providers: [RealtimeBus, RealtimeServer], exports: [RealtimeBus] })
export class RealtimeModule {}
