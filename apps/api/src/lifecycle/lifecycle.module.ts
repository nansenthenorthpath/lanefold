import { Module } from '@nestjs/common';
import { CardLifecycleController } from './card-lifecycle.controller';
import { CardLifecycleService } from './card-lifecycle.service';

@Module({ controllers: [CardLifecycleController], providers: [CardLifecycleService], exports: [CardLifecycleService] })
export class LifecycleModule {}
