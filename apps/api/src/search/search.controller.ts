import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { SearchResultDto } from './search.dto';
import { SearchService } from './search.service';

@ApiTags('search')
@Controller()
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get('boards/:boardId/cards/search')
  @BoardAccess('board.read')
  @ApiQuery({ name: 'q', required: false, description: 'Words to find in the title and description' })
  @ApiQuery({ name: 'assignee', required: false, description: 'Comma-separated user ids or "none"' })
  @ApiQuery({ name: 'priority', required: false, description: 'Comma-separated priorities' })
  @ApiQuery({ name: 'label', required: false, description: 'Comma-separated label ids' })
  @ApiQuery({ name: 'deadlineFrom', required: false })
  @ApiQuery({ name: 'deadlineTo', required: false })
  @ApiQuery({ name: 'archived', required: false, description: '"true" includes archived cards' })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiOkResponse({ type: SearchResultDto })
  run(@Access() access: AccessContext, @Query() query: Record<string, unknown>): Promise<SearchResultDto> {
    return this.search.search(access.boardId, query);
  }
}
