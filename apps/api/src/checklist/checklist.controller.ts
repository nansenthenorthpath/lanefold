import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { ChecklistDto, ChecklistItemDto, CreateChecklistItemDto, UpdateChecklistItemDto } from './checklist.dto';
import { ChecklistService } from './checklist.service';

@ApiTags('checklist')
@Controller()
export class ChecklistController {
  constructor(private readonly checklist: ChecklistService) {}

  @Get('cards/:id/checklist')
  @BoardAccess('board.read', 'card')
  @ApiOkResponse({ type: ChecklistDto })
  list(@Param('id', ParseUUIDPipe) id: string): Promise<ChecklistDto> {
    return this.checklist.list(id);
  }

  @Post('cards/:id/checklist')
  @BoardAccess('card.write', 'card')
  @ApiCreatedResponse({ type: ChecklistItemDto })
  add(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateChecklistItemDto,
  ): Promise<ChecklistItemDto> {
    return this.checklist.add(id, user.id, dto);
  }

  @Patch('checklist-items/:id')
  @BoardAccess('card.write', 'checklistItem')
  @ApiOkResponse({ type: ChecklistItemDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateChecklistItemDto,
  ): Promise<ChecklistItemDto> {
    return this.checklist.update(id, user.id, dto);
  }

  @Delete('checklist-items/:id')
  @HttpCode(204)
  @BoardAccess('card.write', 'checklistItem')
  @ApiNoContentResponse()
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<void> {
    return this.checklist.remove(id, user.id);
  }
}
