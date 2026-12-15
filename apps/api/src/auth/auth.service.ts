import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isValidZone } from '../digest/digest-schedule';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from 'argon2';
import { AUTH_CODES } from '@lanefold/shared';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { LoginResponseDto, UpdateProfileDto, UserDto } from './auth.dto';

const INVALID_CREDENTIALS = new AppException(401, 'INVALID_CREDENTIALS', 'Wrong e-mail or password');

@Injectable()
export class AuthService {
  private decoyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login(email: string, password: string): Promise<LoginResponseDto> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const passwordHash = user?.passwordHash ?? (await this.decoy());
    const matches = await verify(passwordHash, password).catch(() => false);
    if (!user || !matches) throw INVALID_CREDENTIALS;
    if (!user.emailVerifiedAt) {
      throw new AppException(403, AUTH_CODES.emailNotVerified, 'Confirm your e-mail before signing in');
    }
    return { accessToken: await this.jwt.signAsync({ sub: user.id }), user: toUserDto(user) };
  }

  async me(userId: string): Promise<UserDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppException(401, 'UNAUTHORIZED', 'Sign in to continue');
    return toUserDto(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<UserDto> {
    const data: Prisma.UserUpdateInput = {};
    if (dto.timeZone !== undefined) {
      if (typeof dto.timeZone !== 'string' || !isValidZone(dto.timeZone)) {
        throw new AppException(422, 'VALIDATION_FAILED', 'The time zone is not valid. Use a name like Europe/Kyiv');
      }
      data.timeZone = dto.timeZone;
    }
    if (dto.locale !== undefined) {
      if (dto.locale !== 'uk' && dto.locale !== 'en')
        throw new AppException(422, 'VALIDATION_FAILED', 'The language must be uk or en');
      data.locale = dto.locale;
    }
    if (dto.digestEnabled !== undefined) {
      if (typeof dto.digestEnabled !== 'boolean')
        throw new AppException(422, 'VALIDATION_FAILED', 'The digest setting must be true or false');
      data.digestEnabled = dto.digestEnabled;
      if (dto.digestEnabled) {
        const current = await this.prisma.user.findUnique({ where: { id: userId }, select: { digestEnabled: true } });
        if (current && !current.digestEnabled) {
          data.nextDigestAt = null;
          data.nextDigestZone = null;
        }
      }
    }
    const user = await this.prisma.user.update({ where: { id: userId }, data });
    return toUserDto(user);
  }

  private decoy(): Promise<string> {
    this.decoyHash ??= hash('decoy-password-for-constant-time-login');
    return this.decoyHash;
  }
}

function toUserDto(user: {
  id: string;
  email: string;
  name: string;
  timeZone: string;
  locale: string;
  digestEnabled: boolean;
}): UserDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    timeZone: user.timeZone,
    locale: user.locale,
    digestEnabled: user.digestEnabled,
  };
}
