import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { Clock } from '../common/clock';
import { PrismaService } from '../prisma/prisma.service';

export class MyWorkItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) boardId!: string;
  @ApiProperty() boardName!: string;
  @ApiProperty() title!: string;
  @ApiProperty() priority!: string;
  @ApiProperty({ nullable: true, type: String }) deadline!: string | null;
  @ApiProperty() columnName!: string;
  @ApiProperty({ enum: ['overdue', 'soon', 'later', 'none'] }) bucket!: string;
}

@ApiTags('my-work')
@Controller('my-work')
export class MyWorkController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  @Get()
  @ApiBearerAuth()
  @ApiOkResponse({ type: [MyWorkItemDto] })
  async list(@CurrentUser() user: AuthUser): Promise<MyWorkItemDto[]> {
    const now = this.clock.now();
    const soon = new Date(now.getTime() + 7 * 86_400_000);
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        board_id: string;
        board_name: string;
        title: string;
        priority: string;
        deadline: Date | null;
        column_name: string;
      }[]
    >`
      SELECT c.id::text AS id, c.board_id::text AS board_id, b.name AS board_name, c.title, c.priority::text AS priority, c.deadline, col.name AS column_name
      FROM cards c
        JOIN columns col ON col.id = c.column_id
        JOIN boards b ON b.id = c.board_id
        JOIN board_members m ON m.board_id = c.board_id AND m.user_id = ${user.id}::uuid
      WHERE c.assignee_id = ${user.id}::uuid AND c.archived_at IS NULL AND NOT col.is_done
      ORDER BY c.deadline NULLS LAST, c.id
      LIMIT 300`;
    return rows.map((row) => ({
      id: row.id,
      boardId: row.board_id,
      boardName: row.board_name,
      title: row.title,
      priority: row.priority,
      deadline: row.deadline?.toISOString() ?? null,
      columnName: row.column_name,
      bucket: !row.deadline ? 'none' : row.deadline < now ? 'overdue' : row.deadline <= soon ? 'soon' : 'later',
    }));
  }
}
