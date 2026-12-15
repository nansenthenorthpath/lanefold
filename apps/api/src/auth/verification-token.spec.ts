import { EMAIL_VERIFICATION_TTL_MINUTES } from '@lanefold/shared';
import { codeExpiry, codeMatches, generateCode, hashCode, isCoolingDown } from './verification-token';

describe('verification code', () => {
  it('is six digits, zero padded', () => {
    for (let index = 0; index < 500; index += 1) expect(generateCode()).toMatch(/^\d{6}$/);
  });

  it('uses the whole range', () => {
    const leading = new Set(Array.from({ length: 600 }, () => generateCode()[0]));
    expect(leading.size).toBeGreaterThan(7);
  });

  it('stores a keyed hash that depends on the account', () => {
    const hash = hashCode('123456', 'user-a', 'secret');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain('123456');
    expect(hashCode('123456', 'user-b', 'secret')).not.toBe(hash);
    expect(hashCode('123456', 'user-a', 'other')).not.toBe(hash);
  });

  it('compares codes against the stored hash', () => {
    const hash = hashCode('123456', 'user-a', 'secret');
    expect(codeMatches('123456', 'user-a', 'secret', hash)).toBe(true);
    expect(codeMatches('123457', 'user-a', 'secret', hash)).toBe(false);
    expect(codeMatches('123456', 'user-a', 'secret', 'not-hex')).toBe(false);
  });

  it('expires after the configured number of minutes', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    expect(codeExpiry(now).getTime() - now.getTime()).toBe(EMAIL_VERIFICATION_TTL_MINUTES * 60_000);
  });

  it('cools down only inside the window', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    expect(isCoolingDown(null, now, 60)).toBe(false);
    expect(isCoolingDown(new Date('2026-12-15T09:59:30Z'), now, 60)).toBe(true);
    expect(isCoolingDown(new Date('2026-12-15T09:59:00Z'), now, 60)).toBe(false);
  });
});
