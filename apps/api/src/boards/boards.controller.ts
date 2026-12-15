import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import {
  AddMemberDto,
  BoardDetailDto,
  BoardSummaryDto,
  CreateBoardDto,
  MemberDto,
  UpdateBoardDto,
  UpdateMemberDto,
} from './boards.dto';
import { BoardsService } from './boards.service';

@ApiTags('boards')
@Controller('boards')
export class BoardsController {
  constructor(private readonly boards: BoardsService) {}

  @Get()
  @ApiBearerAuth()
  @ApiOkResponse({ type: [BoardSummaryDto] })
  list(@CurrentUser() user: AuthUser): Promise<BoardSummaryDto[]> {
    return this.boards.list(user.id);
  }

  @Post()
  @ApiBearerAuth()
  @ApiCreatedResponse({ type: BoardSummaryDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBoardDto): Promise<BoardSummaryDto> {
    return this.boards.create(user.id, dto.name, dto.columns);
  }

  @Get(':boardId')
  @BoardAccess('board.read')
  @ApiOkResponse({ type: BoardDetailDto })
  detail(@Access() access: AccessContext): Promise<BoardDetailDto> {
    return this.boards.detail(access.boardId, access.role);
  }

  @Patch(':boardId')
  @HttpCode(204)
  @BoardAccess('board.manage')
  @ApiNoContentResponse()
  rename(@Param('boardId', ParseUUIDPipe) boardId: string, @Body() dto: UpdateBoardDto): Promise<void> {
    return this.boards.rename(boardId, dto.name);
  }

  @Delete(':boardId')
  @HttpCode(204)
  @BoardAccess('board.manage')
  @ApiNoContentResponse()
  remove(@Param('boardId', ParseUUIDPipe) boardId: string): Promise<void> {
    return this.boards.remove(boardId);
  }

  @Post(':boardId/members')
  @BoardAccess('board.manage')
  @ApiCreatedResponse({ type: MemberDto })
  addMember(@Param('boardId', ParseUUIDPipe) boardId: string, @Body() dto: AddMemberDto): Promise<MemberDto> {
    return this.boards.addMember(boardId, dto.email, dto.role);
  }

  @Patch(':boardId/members/:userId')
  @BoardAccess('board.manage')
  @ApiOkResponse({ type: MemberDto })
  changeRole(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateMemberDto,
  ): Promise<MemberDto> {
    return this.boards.changeRole(boardId, userId, dto.role);
  }

  @Delete(':boardId/members/:userId')
  @HttpCode(204)
  @BoardAccess('board.manage')
  @ApiNoContentResponse()
  removeMember(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<void> {
    return this.boards.removeMember(boardId, userId);
  }
}
