import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUUID } from 'class-validator';
import { AuthenticatedRequest } from '../auth/auth-user';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { BOARD_ACCESS, BoardAccessMeta, BoardSource } from './board-access.decorator';
import { can } from './board-policy';
import { MembershipService } from './membership.service';

const NOT_FOUND = new AppException(404, 'NOT_FOUND', 'The requested item was not found');

@Injectable()
export class BoardAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.get<BoardAccessMeta>(BOARD_ACCESS, context.getHandler());
    const request = context.switchToHttp().getRequest<AuthenticatedRequest & { boardAccess?: unknown }>();
    const id = request.params[meta.param];
    if (typeof id !== 'string' || !isUUID(id)) throw NOT_FOUND;

    const boardId = await this.resolveBoardId(meta.source, id);
    if (!boardId) throw NOT_FOUND;

    const role = await this.membership.roleOf(request.user.id, boardId);
    if (!role || !can(role, meta.action)) {
      throw new AppException(403, 'FORBIDDEN', 'You do not have permission to do this on this board');
    }
    request.boardAccess = { boardId, role };
    return true;
  }

  private async resolveBoardId(source: BoardSource, id: string): Promise<string | null> {
    switch (source) {
      case 'board':
        return (await this.prisma.board.findUnique({ where: { id }, select: { id: true } }))?.id ?? null;
      case 'card':
        return (await this.prisma.card.findUnique({ where: { id }, select: { boardId: true } }))?.boardId ?? null;
      case 'column':
        return (await this.prisma.column.findUnique({ where: { id }, select: { boardId: true } }))?.boardId ?? null;
      case 'checklistItem':
        return (
          (await this.prisma.checklistItem.findUnique({ where: { id }, select: { boardId: true } }))?.boardId ?? null
        );
      case 'comment':
        return (await this.prisma.comment.findUnique({ where: { id }, select: { boardId: true } }))?.boardId ?? null;
      case 'bulkJob':
        return (await this.prisma.bulkJob.findUnique({ where: { id }, select: { boardId: true } }))?.boardId ?? null;
      case 'automation':
        return (
          (await this.prisma.automationRule.findUnique({ where: { id }, select: { boardId: true } }))?.boardId ?? null
        );
      case 'import':
        return (await this.prisma.import.findUnique({ where: { id }, select: { boardId: true } }))?.boardId ?? null;
      case 'customField':
        return (
          (await this.prisma.customField.findUnique({ where: { id }, select: { boardId: true } }))?.boardId ?? null
        );
    }
  }
}
