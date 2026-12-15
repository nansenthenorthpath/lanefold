import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { CardsModule } from '../cards/cards.module';
import { ChecklistModule } from '../checklist/checklist.module';
import { CommentsModule } from '../comments/comments.module';
import { AutomationController } from './automation.controller';
import { AutomationExecutor } from './automation.executor';
import { AutomationProcessor } from './automation.processor';
import { AutomationRulesService } from './automation-rules.service';
import { AutomationScheduler } from './automation.scheduler';
import { AUTOMATION_QUEUE, AutomationService } from './automation.service';

@Global()
@Module({
  imports: [BullModule.registerQueue({ name: AUTOMATION_QUEUE })],
  providers: [AutomationService],
  exports: [AutomationService, BullModule],
})
export class AutomationCoreModule {}

@Module({
  imports: [AutomationCoreModule, CardsModule, ChecklistModule, CommentsModule],
  controllers: [AutomationController],
  providers: [AutomationRulesService, AutomationExecutor, AutomationScheduler],
  exports: [AutomationExecutor, AutomationScheduler],
})
export class AutomationModule {}

@Module({ imports: [AutomationModule], providers: [AutomationProcessor] })
export class AutomationWorkerModule {}
