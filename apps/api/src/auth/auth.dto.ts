import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Allow, IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'olena.shevchenko@lanefold.test' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Password123!' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}

export class UserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ example: 'Europe/Kyiv' })
  timeZone!: string;

  @ApiProperty({ enum: ['uk', 'en'] })
  locale!: string;

  @ApiProperty()
  digestEnabled!: boolean;
}

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Europe/Kyiv', description: 'IANA time zone; applies from the next digest' })
  @Allow()
  timeZone?: string;

  @ApiPropertyOptional({ enum: ['uk', 'en'] })
  @Allow()
  locale?: string;

  @ApiPropertyOptional()
  @Allow()
  digestEnabled?: boolean;
}

export class LoginResponseDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty({ type: UserDto })
  user!: UserDto;
}

export class RegisterDto {
  @ApiProperty({ example: 'nadia.kovalenko@example.com' })
  @Allow()
  email!: string;

  @ApiProperty({ example: 'Nadia Kovalenko' })
  @Allow()
  name!: string;

  @ApiProperty({
    minLength: 10,
    maxLength: 200,
    description: 'At least 10 characters with a lower case letter, an upper case letter and a digit',
  })
  @Allow()
  password!: string;

  @ApiPropertyOptional({ example: 'Europe/Kyiv' })
  @Allow()
  timeZone?: string;

  @ApiPropertyOptional({ enum: ['uk', 'en'] })
  @Allow()
  locale?: string;
}

export class VerificationRequestedDto {
  @ApiProperty({ enum: ['verification_sent'] })
  status!: 'verification_sent';

  @ApiProperty({ example: 60 })
  cooldownSeconds!: number;

  @ApiPropertyOptional({
    description: 'The code itself. Present only when MAIL_PREVIEW is on, for demo and review setups',
    example: '042517',
  })
  previewCode?: string;
}

export class AuthConfigDto {
  @ApiProperty({ description: 'True when verification codes are returned to the client for demo and review' })
  mailPreview!: boolean;
}

export class VerifyEmailDto {
  @ApiProperty({ example: 'nadia.kovalenko@example.com' })
  @Allow()
  email!: string;

  @ApiProperty({ example: '042517', description: 'The six digit code from the e-mail' })
  @Allow()
  code!: string;
}

export class VerifyEmailResponseDto {
  @ApiProperty({ enum: ['verified'] })
  status!: 'verified';
}

export class ResendVerificationDto {
  @ApiProperty({ example: 'nadia.kovalenko@example.com' })
  @Allow()
  email!: string;
}
