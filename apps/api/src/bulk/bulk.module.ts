import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { CardsModule } from '../cards/cards.module';
import { LifecycleModule } from '../lifecycle/lifecycle.module';
import { SearchModule } from '../search/search.module';
import { BulkController } from './bulk.controller';
import { BulkExecutor } from './bulk.executor';
import { BulkProcessor } from './bulk.processor';
import { BULK_QUEUE, BulkService } from './bulk.service';

@Module({
  imports: [BullModule.registerQueue({ name: BULK_QUEUE }), CardsModule, LifecycleModule, SearchModule],
  controllers: [BulkController],
  providers: [BulkService, BulkExecutor],
  exports: [BulkExecutor],
})
export class BulkModule {}

@Module({ imports: [BulkModule], providers: [BulkProcessor] })
export class BulkWorkerModule {}
