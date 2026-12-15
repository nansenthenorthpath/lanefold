import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { CommentBodyDto, CommentDto, CommentPageDto, CommentQueryDto } from './comments.dto';
import { CommentsService } from './comments.service';

@ApiTags('comments')
@Controller()
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get('cards/:id/comments')
  @BoardAccess('board.read', 'card')
  @ApiOkResponse({ type: CommentPageDto })
  list(@Param('id', ParseUUIDPipe) id: string, @Query() query: CommentQueryDto): Promise<CommentPageDto> {
    return this.comments.list(id, query.limit ?? 50, query.cursor);
  }

  @Post('cards/:id/comments')
  @BoardAccess('card.write', 'card')
  @ApiCreatedResponse({ type: CommentDto })
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CommentBodyDto,
  ): Promise<CommentDto> {
    return this.comments.create(id, user.id, dto.body);
  }

  @Patch('comments/:id')
  @BoardAccess('card.write', 'comment')
  @ApiOkResponse({ type: CommentDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CommentBodyDto,
  ): Promise<CommentDto> {
    return this.comments.update(id, user.id, dto.body);
  }

  @Delete('comments/:id')
  @HttpCode(204)
  @BoardAccess('card.write', 'comment')
  @ApiNoContentResponse()
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Access() access: AccessContext,
  ): Promise<void> {
    return this.comments.remove(id, user.id, access.role);
  }
}
