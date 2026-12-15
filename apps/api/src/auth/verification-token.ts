import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { EMAIL_VERIFICATION_TTL_MINUTES, VERIFICATION_CODE_LENGTH } from '@lanefold/shared';

export function generateCode(): string {
  return randomInt(0, 10 ** VERIFICATION_CODE_LENGTH)
    .toString()
    .padStart(VERIFICATION_CODE_LENGTH, '0');
}

export function hashCode(code: string, userId: string, secret: string): string {
  return createHmac('sha256', secret).update(`${userId}:${code}`).digest('hex');
}

export function codeMatches(code: string, userId: string, secret: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashCode(code, userId, secret), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return candidate.length === stored.length && timingSafeEqual(candidate, stored);
}

export function codeExpiry(now: Date): Date {
  return new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MINUTES * 60 * 1000);
}

export function isCoolingDown(lastIssuedAt: Date | null, now: Date, cooldownSeconds: number): boolean {
  return lastIssuedAt !== null && now.getTime() - lastIssuedAt.getTime() < cooldownSeconds * 1000;
}
