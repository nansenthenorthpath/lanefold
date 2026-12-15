import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { ActivityPageDto, CardDto, CreateCardDto, UpdateCardDto } from './cards.dto';
import { CardsService } from './cards.service';

@ApiTags('cards')
@Controller()
export class CardsController {
  constructor(private readonly cards: CardsService) {}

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
  activity(@Param('id', ParseUUIDPipe) id: string): Promise<ActivityPageDto> {
    return this.cards.activity(id);
  }
}
