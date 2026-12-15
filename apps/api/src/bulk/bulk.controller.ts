import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { BulkJobDto, BulkRequestDto, SkippedPageDto } from './bulk.dto';
import { BulkService } from './bulk.service';

@ApiTags('bulk')
@Controller()
export class BulkController {
  constructor(private readonly bulk: BulkService) {}

  @Post('boards/:boardId/bulk')
  @BoardAccess('card.write')
  @ApiCreatedResponse({ type: BulkJobDto })
  create(
    @Access() access: AccessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: BulkRequestDto,
  ): Promise<BulkJobDto> {
    return this.bulk.create(access.boardId, user.id, dto);
  }

  @Get('bulk-jobs/:id')
  @BoardAccess('board.read', 'bulkJob')
  @ApiOkResponse({ type: BulkJobDto })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<BulkJobDto> {
    return this.bulk.get(id);
  }

  @Get('bulk-jobs/:id/skipped')
  @BoardAccess('board.read', 'bulkJob')
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiOkResponse({ type: SkippedPageDto })
  skipped(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ): Promise<SkippedPageDto> {
    return this.bulk.skipped(id, Math.min(Math.max(Number(limit) || 50, 1), 200), cursor);
  }
}
