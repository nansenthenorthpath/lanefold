import { Body, Controller, Delete, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { CustomFieldDto } from '../boards/boards.dto';
import { CreateCustomFieldDto } from './custom-fields.dto';
import { CustomFieldsService } from './custom-fields.service';

@ApiTags('custom-fields')
@Controller()
export class CustomFieldsController {
  constructor(private readonly fields: CustomFieldsService) {}

  @Post('boards/:boardId/custom-fields')
  @BoardAccess('customField.manage')
  @ApiCreatedResponse({ type: CustomFieldDto })
  create(@Access() access: AccessContext, @Body() dto: CreateCustomFieldDto): Promise<CustomFieldDto> {
    return this.fields.create(access.boardId, dto);
  }

  @Delete('custom-fields/:id')
  @HttpCode(204)
  @BoardAccess('customField.manage', 'customField')
  @ApiNoContentResponse()
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.fields.remove(id);
  }
}
