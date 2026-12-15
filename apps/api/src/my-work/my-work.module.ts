import { Module } from '@nestjs/common';
import { MyWorkController } from './my-work.controller';

@Module({ controllers: [MyWorkController] })
export class MyWorkModule {}
