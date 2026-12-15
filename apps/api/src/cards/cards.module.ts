import { Module } from '@nestjs/common';
import { CustomFieldsController } from '../custom-fields/custom-fields.controller';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { CardMovesService } from './card-moves.service';
import { ColumnCardsController } from './column-cards.controller';
import { ColumnCardsService } from './column-cards.service';
import { CardsController } from './cards.controller';
import { CardsService } from './cards.service';

@Module({
  controllers: [CardsController, ColumnCardsController, CustomFieldsController],
  providers: [CardsService, ColumnCardsService, CardMovesService, CustomFieldsService],
  exports: [CardsService, CardMovesService],
})
export class CardsModule {}
