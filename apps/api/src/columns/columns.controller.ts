import { Body, Controller, Delete, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { ColumnDto } from '../boards/boards.dto';
import { CreateColumnDto, UpdateColumnDto } from './columns.dto';
import { ColumnsService } from './columns.service';

@ApiTags('columns')
@Controller()
export class ColumnsController {
  constructor(private readonly columns: ColumnsService) {}

  @Post('boards/:boardId/columns')
  @BoardAccess('column.write')
  @ApiCreatedResponse({ type: ColumnDto })
  create(@Access() access: AccessContext, @Body() dto: CreateColumnDto): Promise<ColumnDto> {
    return this.columns.create(access.boardId, access.role, dto);
  }

  @Patch('columns/:id')
  @BoardAccess('column.write', 'column')
  @ApiOkResponse({ type: ColumnDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Access() access: AccessContext,
    @Body() dto: UpdateColumnDto,
  ): Promise<ColumnDto> {
    return this.columns.update(id, access.boardId, access.role, dto);
  }

  @Delete('columns/:id')
  @HttpCode(204)
  @BoardAccess('column.write', 'column')
  @ApiNoContentResponse()
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.columns.remove(id);
  }
}
