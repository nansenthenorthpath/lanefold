import { Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { CardDto } from '../cards/cards.dto';
import { CardLifecycleService } from './card-lifecycle.service';

@ApiTags('cards')
@Controller('cards/:id')
export class CardLifecycleController {
  constructor(private readonly lifecycle: CardLifecycleService) {}

  @Post('archive')
  @HttpCode(200)
  @BoardAccess('card.write', 'card')
  @ApiOkResponse({ type: CardDto })
  archive(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<CardDto> {
    return this.lifecycle.archive(id, user.id);
  }

  @Post('restore')
  @HttpCode(200)
  @BoardAccess('card.write', 'card')
  @ApiOkResponse({ type: CardDto })
  restore(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<CardDto> {
    return this.lifecycle.restore(id, user.id);
  }
}
