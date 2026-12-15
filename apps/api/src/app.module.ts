import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessModule } from './access/access.module';
import { CardsModule } from './cards/cards.module';
import { BoardsModule } from './boards/boards.module';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { parseEnv } from './config/env';
import { HealthController } from './health.controller';
import { SearchModule } from './search/search.module';
import { ChecklistModule } from './checklist/checklist.module';
import { CommentsModule } from './comments/comments.module';
import { NotificationsModule } from './notifications/notifications.module';
import { DependenciesModule } from './dependencies/dependencies.module';
import { RealtimeModule } from './realtime/realtime.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: (raw) => parseEnv(raw) }),
    CommonModule,
    PrismaModule,
    AuthModule,
    AccessModule,
    RealtimeModule,
    BoardsModule,
    CardsModule,
    SearchModule,
    DependenciesModule,
    ChecklistModule,
    CommentsModule,
    NotificationsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
