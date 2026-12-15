import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type User } from '@prisma/client';
import { hash } from 'argon2';
import { z } from 'zod';
import {
  AUTH_CODES,
  EMAIL_VERIFICATION_TTL_MINUTES,
  VERIFICATION_MAX_ATTEMPTS,
  registerSchema,
  resendVerificationSchema,
  VERIFICATION_RESEND_COOLDOWN_SECONDS,
  verifyEmailSchema,
} from '@lanefold/shared';
import { Clock } from '../common/clock';
import { AppException } from '../common/errors/app-exception';
import { isValidZone } from '../digest/digest-schedule';
import type { Env } from '../config/env';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { VerificationRequestedDto, VerifyEmailResponseDto } from './auth.dto';
import { accountExistsMail, verificationMail } from './verification-mail';
import { codeExpiry, codeMatches, generateCode, hashCode, isCoolingDown } from './verification-token';

const DEFAULT_TIME_ZONE = 'Europe/Kyiv';

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const fields = new Map<string, string[]>();
  for (const issue of result.error.issues) {
    const field = issue.path.join('.') || 'body';
    fields.set(field, [...(fields.get(field) ?? []), issue.message]);
  }
  const details = [...fields].map(([field, messages]) => ({ field, messages }));
  throw new AppException(400, 'VALIDATION_FAILED', 'The request is not valid', details);
}

@Injectable()
export class RegistrationService implements OnModuleInit {
  private readonly logger = new Logger(RegistrationService.name);
  private readonly appUrl: string;
  private readonly secret: string;
  readonly mailPreview: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly clock: Clock,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get('APP_URL', { infer: true });
    this.secret = config.get('JWT_SECRET', { infer: true });
    this.mailPreview = config.get('MAIL_PREVIEW', { infer: true }) === 'true';
  }

  onModuleInit(): void {
    if (this.mailPreview) {
      this.logger.warn(
        'MAIL_PREVIEW is on: e-mail verification codes are returned in API responses and shown on screen. Use it for demos and review only; set MAIL_PREVIEW=false for any real deployment.',
      );
    }
  }

  async register(body: unknown): Promise<VerificationRequestedDto> {
    const input = parse(registerSchema, body);
    if (input.timeZone !== undefined && !isValidZone(input.timeZone)) {
      throw new AppException(400, 'VALIDATION_FAILED', 'The request is not valid', [
        { field: 'timeZone', messages: ['timeZoneInvalid'] },
      ]);
    }
    const passwordHash = await hash(input.password);
    const existing = await this.findByEmail(input.email);
    if (existing) return this.accepted(await this.notifyExisting(existing));
    try {
      const user = await this.prisma.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash,
          timeZone: input.timeZone ?? DEFAULT_TIME_ZONE,
          locale: input.locale ?? 'uk',
        },
      });
      return this.accepted(await this.issue(user));
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
      const winner = await this.findByEmail(input.email);
      return this.accepted(winner ? await this.notifyExisting(winner) : null);
    }
  }

  async resend(body: unknown): Promise<VerificationRequestedDto> {
    const { email } = parse(resendVerificationSchema, body);
    const user = await this.findByEmail(email);
    return this.accepted(user && !user.emailVerifiedAt ? await this.issue(user) : null);
  }

  async verify(body: unknown): Promise<VerifyEmailResponseDto> {
    const { email, code } = parse(verifyEmailSchema, body);
    const user = await this.findByEmail(email);
    if (!user) throw new AppException(400, AUTH_CODES.codeInvalid, 'This code is not correct');
    if (user.emailVerifiedAt) {
      throw new AppException(409, AUTH_CODES.codeUsed, 'This address is already confirmed');
    }
    const now = this.clock.now();
    const row = await this.prisma.emailVerificationToken.findFirst({
      where: { userId: user.id, usedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!row) throw new AppException(400, AUTH_CODES.codeInvalid, 'This code is not correct');
    if (row.expiresAt <= now) throw new AppException(410, AUTH_CODES.codeExpired, 'This code has expired');
    const counted = await this.prisma.emailVerificationToken.updateMany({
      where: { id: row.id, usedAt: null, attempts: { lt: VERIFICATION_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count === 0) {
      throw new AppException(429, AUTH_CODES.codeLocked, 'Too many wrong codes. Ask for a new one');
    }
    if (!codeMatches(code, user.id, this.secret, row.tokenHash)) {
      throw new AppException(400, AUTH_CODES.codeInvalid, 'This code is not correct');
    }
    const consumed = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.emailVerificationToken.updateMany({
        where: { id: row.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count === 0) return false;
      await tx.user.updateMany({ where: { id: user.id, emailVerifiedAt: null }, data: { emailVerifiedAt: now } });
      await tx.emailVerificationToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } });
      return true;
    });
    if (!consumed) throw new AppException(409, AUTH_CODES.codeUsed, 'This code was already used');
    return { status: 'verified' };
  }

  private accepted(code: string | null): VerificationRequestedDto {
    const body: VerificationRequestedDto = {
      status: 'verification_sent',
      cooldownSeconds: VERIFICATION_RESEND_COOLDOWN_SECONDS,
    };
    if (this.mailPreview && code) body.previewCode = code;
    return body;
  }

  private findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
  }

  private async notifyExisting(user: User): Promise<string | null> {
    if (!user.emailVerifiedAt) return this.issue(user);
    await this.deliver(
      accountExistsMail({ to: user.email, name: user.name, locale: user.locale, appUrl: this.appUrl }),
    );
    return null;
  }

  private async issue(user: User): Promise<string | null> {
    const now = this.clock.now();
    const latest = await this.prisma.emailVerificationToken.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (isCoolingDown(latest?.createdAt ?? null, now, VERIFICATION_RESEND_COOLDOWN_SECONDS)) return null;
    const code = generateCode();
    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      }),
      this.prisma.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash: hashCode(code, user.id, this.secret),
          expiresAt: codeExpiry(now),
          createdAt: now,
        },
      }),
    ]);
    await this.deliver(
      verificationMail({
        to: user.email,
        name: user.name,
        locale: user.locale,
        code,
        ttlMinutes: EMAIL_VERIFICATION_TTL_MINUTES,
      }),
    );
    return code;
  }

  private async deliver(mail: Parameters<MailService['send']>[0]): Promise<void> {
    try {
      await this.mail.send(mail);
    } catch (error) {
      this.logger.error(
        `Could not send "${mail.subject}": ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}
