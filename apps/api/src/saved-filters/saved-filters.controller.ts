import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { AppException } from '../common/errors/app-exception';
import { CreateSavedFilterDto, SavedFilterDto, UpdateSavedFilterDto } from './saved-filters.dto';
import { SavedFiltersService } from './saved-filters.service';

const ownedId = new ParseUUIDPipe({
  exceptionFactory: () => new AppException(404, 'NOT_FOUND', 'The saved filter was not found'),
});

@ApiTags('saved-filters')
@Controller()
export class SavedFiltersController {
  constructor(private readonly filters: SavedFiltersService) {}

  @Get('boards/:boardId/saved-filters')
  @BoardAccess('board.read')
  @ApiOkResponse({ type: [SavedFilterDto] })
  list(@Param('boardId', ParseUUIDPipe) boardId: string, @CurrentUser() user: AuthUser): Promise<SavedFilterDto[]> {
    return this.filters.list(boardId, user.id);
  }

  @Post('boards/:boardId/saved-filters')
  @BoardAccess('board.read')
  @ApiCreatedResponse({ type: SavedFilterDto })
  create(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateSavedFilterDto,
  ): Promise<SavedFilterDto> {
    return this.filters.create(boardId, user.id, dto);
  }

  @Patch('saved-filters/:id')
  @ApiBearerAuth()
  @ApiOkResponse({ type: SavedFilterDto })
  update(
    @Param('id', ownedId) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateSavedFilterDto,
  ): Promise<SavedFilterDto> {
    return this.filters.update(id, user.id, dto);
  }

  @Delete('saved-filters/:id')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiNoContentResponse()
  remove(@Param('id', ownedId) id: string, @CurrentUser() user: AuthUser): Promise<void> {
    return this.filters.remove(id, user.id);
  }
}
