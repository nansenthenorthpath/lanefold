import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiParam } from '@nestjs/swagger';
import { BoardAction } from './board-policy';
import { BoardAccessGuard } from './board-access.guard';

export type BoardSource =
  'board' | 'card' | 'column' | 'customField' | 'checklistItem' | 'comment' | 'bulkJob' | 'automation' | 'import';

export interface BoardAccessMeta {
  action: BoardAction;
  source: BoardSource;
  param: string;
}

export const BOARD_ACCESS = 'boardAccess';

export function BoardAccess(action: BoardAction, source: BoardSource = 'board', param?: string) {
  const meta: BoardAccessMeta = { action, source, param: param ?? (source === 'board' ? 'boardId' : 'id') };
  return applyDecorators(
    SetMetadata(BOARD_ACCESS, meta),
    UseGuards(BoardAccessGuard),
    ApiBearerAuth(),
    ApiParam({ name: meta.param, format: 'uuid' }),
    ApiForbiddenResponse({ description: 'The user has no access to this board or the role is too low' }),
  );
}
