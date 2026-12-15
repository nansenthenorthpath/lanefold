import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Access, AccessContext } from '../access/access-context';
import { BoardAccess } from '../access/board-access.decorator';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { AutomationRulesService } from './automation-rules.service';
import { RuleBodyDto, RuleDto, RulePatchDto, RunPageDto } from './automation-rules.dto';

@ApiTags('automations')
@Controller()
export class AutomationController {
  constructor(private readonly rules: AutomationRulesService) {}

  @Get('boards/:boardId/automations')
  @BoardAccess('automation.manage')
  @ApiOkResponse({ type: [RuleDto] })
  list(@Access() access: AccessContext): Promise<RuleDto[]> {
    return this.rules.list(access.boardId);
  }

  @Post('boards/:boardId/automations')
  @BoardAccess('automation.manage')
  @ApiCreatedResponse({ type: RuleDto })
  create(@Access() access: AccessContext, @CurrentUser() user: AuthUser, @Body() dto: RuleBodyDto): Promise<RuleDto> {
    return this.rules.create(access.boardId, user.id, dto);
  }

  @Patch('automations/:id')
  @BoardAccess('automation.manage', 'automation')
  @ApiOkResponse({ type: RuleDto })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RulePatchDto): Promise<RuleDto> {
    return this.rules.update(id, dto);
  }

  @Delete('automations/:id')
  @HttpCode(204)
  @BoardAccess('automation.manage', 'automation')
  @ApiNoContentResponse()
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.rules.remove(id);
  }

  @Get('boards/:boardId/automation-runs')
  @BoardAccess('automation.manage')
  @ApiQuery({ name: 'ruleId', required: false })
  @ApiQuery({ name: 'status', required: false, enum: ['QUEUED', 'RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED'] })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiOkResponse({ type: RunPageDto })
  runs(
    @Access() access: AccessContext,
    @Query('ruleId') ruleId?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ): Promise<RunPageDto> {
    return this.rules.runs(access.boardId, {
      ruleId,
      status,
      limit: Math.min(Math.max(Number(limit) || 30, 1), 100),
      cursor,
    });
  }
}
