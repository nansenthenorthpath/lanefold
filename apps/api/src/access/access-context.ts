import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { BoardRole } from '@lanefold/shared';
import { AuthenticatedRequest } from '../auth/auth-user';

export interface AccessContext {
  boardId: string;
  role: BoardRole;
}

export const Access = createParamDecorator((_data: unknown, context: ExecutionContext): AccessContext => {
  return context.switchToHttp().getRequest<AuthenticatedRequest & { boardAccess: AccessContext }>().boardAccess;
});
