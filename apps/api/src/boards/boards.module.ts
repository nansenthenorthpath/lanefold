import { Module } from '@nestjs/common';
import { ColumnsController } from '../columns/columns.controller';
import { ColumnsService } from '../columns/columns.service';
import { BoardsController } from './boards.controller';
import { BoardsService } from './boards.service';

@Module({
  controllers: [BoardsController, ColumnsController],
  providers: [BoardsService, ColumnsService],
})
export class BoardsModule {}
