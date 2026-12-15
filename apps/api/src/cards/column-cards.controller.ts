import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { BoardAccess } from '../access/board-access.decorator';
import { ColumnCardsDto } from './column-cards.dto';
import { ColumnCardsService } from './column-cards.service';

@ApiTags('columns')
@Controller()
export class ColumnCardsController {
  constructor(private readonly columnCards: ColumnCardsService) {}

  @Get('columns/:id/cards')
  @BoardAccess('board.read', 'column')
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiOkResponse({ type: ColumnCardsDto })
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ): Promise<ColumnCardsDto> {
    return this.columnCards.list(id, limit, cursor);
  }
}
