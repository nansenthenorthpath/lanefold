import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AppException } from '../common/errors/app-exception';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { NotificationPageDto, NotificationQueryDto, UnreadCountDto } from './notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOkResponse({ type: NotificationPageDto })
  list(@CurrentUser() user: AuthUser, @Query() query: NotificationQueryDto): Promise<NotificationPageDto> {
    return this.notifications.list(user.id, query.limit ?? 30, query.cursor, query.unread === true);
  }

  @Get('unread-count')
  @ApiOkResponse({ type: UnreadCountDto })
  async unread(@CurrentUser() user: AuthUser): Promise<UnreadCountDto> {
    return { count: await this.notifications.unreadCount(user.id) };
  }

  @Post('read-all')
  @HttpCode(200)
  @ApiOkResponse({ type: UnreadCountDto })
  async readAll(@CurrentUser() user: AuthUser): Promise<UnreadCountDto> {
    return { count: await this.notifications.markAllRead(user.id) };
  }

  @Post(':id/read')
  @HttpCode(200)
  @ApiOkResponse({ type: UnreadCountDto })
  async read(
    @Param(
      'id',
      new ParseUUIDPipe({
        exceptionFactory: () => new AppException(404, 'NOT_FOUND', 'The notification was not found'),
      }),
    )
    id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<UnreadCountDto> {
    return { count: await this.notifications.markRead(user.id, id) };
  }
}
