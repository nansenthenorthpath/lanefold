import { Module } from '@nestjs/common';
import { CustomFieldsController } from '../custom-fields/custom-fields.controller';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { CardMovesService } from './card-moves.service';
import { CardsController } from './cards.controller';
import { CardsService } from './cards.service';

@Module({
  controllers: [CardsController, CustomFieldsController],
  providers: [CardsService, CardMovesService, CustomFieldsService],
})
export class CardsModule {}
