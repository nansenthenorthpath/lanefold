import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;
export const NAME_MAX_LENGTH = 120;
export const LOCALES = ['uk', 'en'] as const;
export type AppLocale = (typeof LOCALES)[number];

export const AUTH_ERROR_CODES = {
  emailRequired: 'emailRequired',
  emailInvalid: 'emailInvalid',
  nameRequired: 'nameRequired',
  nameTooLong: 'nameTooLong',
  passwordRequired: 'passwordRequired',
  passwordTooShort: 'passwordTooShort',
  passwordTooLong: 'passwordTooLong',
  passwordNeedsLower: 'passwordNeedsLower',
  passwordNeedsUpper: 'passwordNeedsUpper',
  passwordNeedsDigit: 'passwordNeedsDigit',
  passwordContainsEmail: 'passwordContainsEmail',
  codeRequired: 'codeRequired',
  codeFormat: 'codeFormat',
  localeInvalid: 'localeInvalid',
  timeZoneInvalid: 'timeZoneInvalid',
} as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

export interface PasswordChecks {
  length: boolean;
  lower: boolean;
  upper: boolean;
  digit: boolean;
}

export function passwordChecks(password: string): PasswordChecks {
  return {
    length: password.length >= PASSWORD_MIN_LENGTH,
    lower: /\p{Ll}/u.test(password),
    upper: /\p{Lu}/u.test(password),
    digit: /\d/u.test(password),
  };
}

export function passwordScore(password: string): 0 | 1 | 2 | 3 | 4 {
  const checks = passwordChecks(password);
  return [checks.length, checks.lower, checks.upper, checks.digit].filter(Boolean).length as 0 | 1 | 2 | 3 | 4;
}

function containsEmailName(password: string, email: string): boolean {
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  return local.length >= 4 && password.toLowerCase().includes(local);
}

const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, AUTH_ERROR_CODES.emailRequired)
  .max(254, AUTH_ERROR_CODES.emailInvalid)
  .pipe(z.email(AUTH_ERROR_CODES.emailInvalid));

export const passwordField = z
  .string()
  .min(1, AUTH_ERROR_CODES.passwordRequired)
  .superRefine((value, ctx) => {
    if (value.length === 0) return;
    const checks = passwordChecks(value);
    const fail = (message: AuthErrorCode) => ctx.addIssue({ code: 'custom', message });
    if (value.length > PASSWORD_MAX_LENGTH) fail(AUTH_ERROR_CODES.passwordTooLong);
    if (!checks.length) fail(AUTH_ERROR_CODES.passwordTooShort);
    if (!checks.lower) fail(AUTH_ERROR_CODES.passwordNeedsLower);
    if (!checks.upper) fail(AUTH_ERROR_CODES.passwordNeedsUpper);
    if (!checks.digit) fail(AUTH_ERROR_CODES.passwordNeedsDigit);
  });

export const registerSchema = z
  .object({
    email: emailField,
    name: z.string().trim().min(1, AUTH_ERROR_CODES.nameRequired).max(NAME_MAX_LENGTH, AUTH_ERROR_CODES.nameTooLong),
    password: passwordField,
    timeZone: z.string().trim().min(1).max(64).optional(),
    locale: z.enum(LOCALES, AUTH_ERROR_CODES.localeInvalid).optional(),
  })
  .superRefine((value, ctx) => {
    if (containsEmailName(value.password, value.email)) {
      ctx.addIssue({ code: 'custom', path: ['password'], message: AUTH_ERROR_CODES.passwordContainsEmail });
    }
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const VERIFICATION_CODE_LENGTH = 6;

export const verifyEmailSchema = z.object({
  email: emailField,
  code: z
    .string()
    .trim()
    .min(1, AUTH_ERROR_CODES.codeRequired)
    .regex(/^\d{6}$/, AUTH_ERROR_CODES.codeFormat),
});

export const resendVerificationSchema = z.object({ email: emailField });

export const EMAIL_VERIFICATION_TTL_MINUTES = 15;
export const VERIFICATION_MAX_ATTEMPTS = 5;
export const VERIFICATION_RESEND_COOLDOWN_SECONDS = 60;

export const AUTH_CODES = {
  emailNotVerified: 'EMAIL_NOT_VERIFIED',
  codeInvalid: 'VERIFICATION_CODE_INVALID',
  codeExpired: 'VERIFICATION_CODE_EXPIRED',
  codeUsed: 'VERIFICATION_CODE_USED',
  codeLocked: 'VERIFICATION_CODE_LOCKED',
} as const;
