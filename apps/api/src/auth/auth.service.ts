import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from 'argon2';
import { AppException } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { LoginResponseDto, UserDto } from './auth.dto';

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
    return { accessToken: await this.jwt.signAsync({ sub: user.id }), user: toUserDto(user) };
  }

  async me(userId: string): Promise<UserDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppException(401, 'UNAUTHORIZED', 'Sign in to continue');
    return toUserDto(user);
  }

  private decoy(): Promise<string> {
    this.decoyHash ??= hash('decoy-password-for-constant-time-login');
    return this.decoyHash;
  }
}

function toUserDto(user: { id: string; email: string; name: string }): UserDto {
  return { id: user.id, email: user.email, name: user.name };
}
