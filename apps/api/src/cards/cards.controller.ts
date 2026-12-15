import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { ActivityPageDto, ActivityQueryDto, CardDto, CreateCardDto, UpdateCardDto } from './cards.dto';
import { CardMovesService } from './card-moves.service';
import { CardsService } from './cards.service';
import { MoveCardDto } from './move-card.dto';

@ApiTags('cards')
@Controller()
export class CardsController {
  constructor(
    private readonly cards: CardsService,
    private readonly moves: CardMovesService,
  ) {}

  @Post('boards/:boardId/cards')
  @BoardAccess('card.write')
  @ApiCreatedResponse({ type: CardDto })
  create(@Access() access: AccessContext, @CurrentUser() user: AuthUser, @Body() dto: CreateCardDto): Promise<CardDto> {
    return this.cards.create(access.boardId, user.id, dto);
  }

  @Get('cards/:id')
  @BoardAccess('board.read', 'card')
  @ApiOkResponse({ type: CardDto })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<CardDto> {
    return this.cards.get(id);
  }

  @Patch('cards/:id')
  @BoardAccess('card.write', 'card')
  @ApiOkResponse({ type: CardDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateCardDto,
  ): Promise<CardDto> {
    return this.cards.update(id, user.id, dto);
  }

  @Post('cards/:id/move')
  @HttpCode(200)
  @BoardAccess('card.write', 'card')
  @ApiOkResponse({ type: CardDto })
  move(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: MoveCardDto,
  ): Promise<CardDto> {
    return this.moves.move(id, user.id, dto);
  }

  @Delete('cards/:id')
  @HttpCode(204)
  @BoardAccess('card.write', 'card')
  @ApiNoContentResponse()
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.cards.remove(id);
  }

  @Get('cards/:id/activity')
  @BoardAccess('board.read', 'card')
  @ApiOkResponse({ type: ActivityPageDto })
  activity(@Param('id', ParseUUIDPipe) id: string, @Query() query: ActivityQueryDto): Promise<ActivityPageDto> {
    return this.cards.activity(id, query.limit ?? 50, query.cursor);
  }
}
