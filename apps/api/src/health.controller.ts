import { Controller, Get, Res } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from './auth/public.decorator';
import { ShutdownState } from './common/shutdown-state';
import { PrismaService } from './prisma/prisma.service';
import { RedisService } from './redis/redis.service';

class HealthDto {
  @ApiProperty({ example: 'ok' })
  status!: string;
}

class ReadinessDto extends HealthDto {
  @ApiProperty({ example: 'up' }) database!: string;
  @ApiProperty({ example: 'up' }) redis!: string;
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly shutdown: ShutdownState,
  ) {}

  @Public()
  @Get('live')
  @ApiOkResponse({ type: HealthDto })
  live(): HealthDto {
    return { status: 'ok' };
  }

  @Public()
  @Get('ready')
  @ApiOkResponse({ type: ReadinessDto })
  @ApiServiceUnavailableResponse({ type: ReadinessDto })
  async ready(@Res({ passthrough: true }) response: Response): Promise<ReadinessDto> {
    const [database, redis] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(
        () => 'up',
        () => 'down',
      ),
      this.redis.publisher.ping().then(
        () => 'up',
        () => 'down',
      ),
    ]);
    const ready = database === 'up' && redis === 'up' && !this.shutdown.draining;
    if (!ready) response.status(503);
    return { status: this.shutdown.draining ? 'draining' : ready ? 'ok' : 'unavailable', database, redis };
  }
}
