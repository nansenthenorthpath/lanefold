import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessModule } from './access/access.module';
import { CardsModule } from './cards/cards.module';
import { BoardsModule } from './boards/boards.module';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { parseEnv } from './config/env';
import { HealthController } from './health.controller';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: (raw) => parseEnv(raw) }),
    CommonModule,
    PrismaModule,
    AuthModule,
    AccessModule,
    BoardsModule,
    CardsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
