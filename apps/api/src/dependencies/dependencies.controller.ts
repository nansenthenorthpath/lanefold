import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { AddDependencyDto, DependenciesDto } from './dependencies.dto';
import { DependenciesService } from './dependencies.service';

@ApiTags('dependencies')
@Controller('cards/:id')
export class DependenciesController {
  constructor(private readonly dependencies: DependenciesService) {}

  @Get('dependencies')
  @BoardAccess('board.read', 'card')
  @ApiOkResponse({ type: DependenciesDto })
  list(@Param('id', ParseUUIDPipe) id: string): Promise<DependenciesDto> {
    return this.dependencies.list(id);
  }

  @Post('blocks')
  @HttpCode(200)
  @BoardAccess('card.write', 'card')
  @ApiOkResponse({ type: DependenciesDto })
  add(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AddDependencyDto,
  ): Promise<DependenciesDto> {
    return this.dependencies.add(id, dto.blockedId, user.id);
  }

  @Delete('blocks/:blockedId')
  @HttpCode(204)
  @BoardAccess('card.write', 'card')
  @ApiNoContentResponse()
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('blockedId', ParseUUIDPipe) blockedId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.dependencies.remove(id, blockedId, user.id);
  }
}
