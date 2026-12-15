import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessModule } from './access/access.module';
import { CardsModule } from './cards/cards.module';
import { BoardsModule } from './boards/boards.module';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { RateLimitModule } from './common/rate-limit.module';
import { parseEnv } from './config/env';
import { HealthController } from './health.controller';
import { SearchModule } from './search/search.module';
import { SavedFiltersModule } from './saved-filters/saved-filters.module';
import { ChecklistModule } from './checklist/checklist.module';
import { CommentsModule } from './comments/comments.module';
import { NotificationsModule } from './notifications/notifications.module';
import { LifecycleModule } from './lifecycle/lifecycle.module';
import { AutomationCoreModule, AutomationModule, AutomationWorkerModule } from './automation/automation.module';
import { BulkModule, BulkWorkerModule } from './bulk/bulk.module';
import { DigestModule, DigestWorkerModule } from './digest/digest.module';
import { MyWorkModule } from './my-work/my-work.module';
import { ImportsModule, ImportsWorkerModule } from './imports/imports.module';
import { MailModule } from './mail/mail.module';
import { QueueModule } from './queue/queue.module';
import { DemoModule } from './demo/demo.module';
import { DependenciesModule } from './dependencies/dependencies.module';
import { RealtimeModule, RealtimeServerModule } from './realtime/realtime.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: (raw) => parseEnv(raw) }),
    CommonModule,
    RateLimitModule,
    PrismaModule,
    AuthModule,
    AccessModule,
    RealtimeModule,
    RealtimeServerModule,
    BoardsModule,
    CardsModule,
    SearchModule,
    DependenciesModule,
    DemoModule,
    ChecklistModule,
    SavedFiltersModule,
    CommentsModule,
    NotificationsModule,
    LifecycleModule,
    QueueModule,
    BulkModule,
    MailModule,
    AutomationCoreModule,
    AutomationModule,
    ImportsModule,
    MyWorkModule,
    DigestModule,
    ...(process.env.EMBEDDED_WORKER === 'true'
      ? [BulkWorkerModule, AutomationWorkerModule, ImportsWorkerModule, DigestWorkerModule]
      : []),
  ],
  controllers: [HealthController],
})
export class AppModule {}
