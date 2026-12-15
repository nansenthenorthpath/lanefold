import { Injectable } from '@nestjs/common';
import { BoardRole } from '@lanefold/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MembershipService {
  constructor(private readonly prisma: PrismaService) {}

  async roleOf(userId: string, boardId: string): Promise<BoardRole | null> {
    const member = await this.prisma.boardMember.findUnique({
      where: { boardId_userId: { boardId, userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  }
}
