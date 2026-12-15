import { Throttle } from '@nestjs/throttler';
import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiAcceptedResponse, ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from './auth-user';
import {
  AuthConfigDto,
  LoginDto,
  LoginResponseDto,
  RegisterDto,
  ResendVerificationDto,
  UpdateProfileDto,
  UserDto,
  VerificationRequestedDto,
  VerifyEmailDto,
  VerifyEmailResponseDto,
} from './auth.dto';
import { RegistrationService } from './registration.service';
import { AuthService } from './auth.service';
import { Public } from './public.decorator';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly registration: RegistrationService,
  ) {}

  @Public()
  @Get('config')
  @ApiOkResponse({ type: AuthConfigDto })
  config(): AuthConfigDto {
    return { mailPreview: this.registration.mailPreview };
  }

  @Public()
  @Throttle({ default: { limit: () => Number(process.env.REGISTER_LIMIT_PER_MINUTE ?? 5), ttl: 60_000 } })
  @Post('register')
  @HttpCode(202)
  @ApiAcceptedResponse({ type: VerificationRequestedDto })
  register(@Body() dto: RegisterDto): Promise<VerificationRequestedDto> {
    return this.registration.register(dto);
  }

  @Public()
  @Throttle({ default: { limit: () => Number(process.env.LOGIN_LIMIT_PER_MINUTE ?? 10), ttl: 60_000 } })
  @Post('verify-email')
  @HttpCode(200)
  @ApiOkResponse({ type: VerifyEmailResponseDto })
  verifyEmail(@Body() dto: VerifyEmailDto): Promise<VerifyEmailResponseDto> {
    return this.registration.verify(dto);
  }

  @Public()
  @Throttle({ default: { limit: () => Number(process.env.REGISTER_LIMIT_PER_MINUTE ?? 5), ttl: 60_000 } })
  @Post('resend-verification')
  @HttpCode(202)
  @ApiAcceptedResponse({ type: VerificationRequestedDto })
  resendVerification(@Body() dto: ResendVerificationDto): Promise<VerificationRequestedDto> {
    return this.registration.resend(dto);
  }

  @Public()
  @Throttle({ default: { limit: () => Number(process.env.LOGIN_LIMIT_PER_MINUTE ?? 10), ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  @ApiOkResponse({ type: LoginResponseDto })
  login(@Body() dto: LoginDto): Promise<LoginResponseDto> {
    return this.auth.login(dto.email, dto.password);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOkResponse({ type: UserDto })
  me(@CurrentUser() user: AuthUser): Promise<UserDto> {
    return this.auth.me(user.id);
  }

  @Patch('me')
  @ApiBearerAuth()
  @ApiOkResponse({ type: UserDto })
  updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto): Promise<UserDto> {
    return this.auth.updateProfile(user.id, dto);
  }
}
