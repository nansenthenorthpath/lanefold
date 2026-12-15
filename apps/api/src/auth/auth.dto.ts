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
