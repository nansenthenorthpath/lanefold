import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import { Env } from '../config/env';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo-accounts';

class DemoAccountDto {
  @ApiProperty() email!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['OWNER', 'VIEWER'] }) role!: string;
}

class DemoDto {
  @ApiProperty() enabled!: boolean;
  @ApiProperty({ nullable: true, type: String }) password!: string | null;
  @ApiProperty({ type: [DemoAccountDto] }) accounts!: DemoAccountDto[];
}

@ApiTags('demo')
@Controller('demo')
export class DemoController {
  constructor(private readonly config: ConfigService<Env, true>) {}

  @Public()
  @Get()
  @ApiOkResponse({ type: DemoDto })
  show(): DemoDto {
    if (this.config.get('DEMO_MODE', { infer: true }) !== 'true')
      return { enabled: false, password: null, accounts: [] };
    return { enabled: true, password: DEMO_PASSWORD, accounts: DEMO_ACCOUNTS.map((account) => ({ ...account })) };
  }
}
