import type { AuthErrorCode } from '@lanefold/shared';
import type { MessageKey } from '../i18n/locales/en';

const KEYS: Record<AuthErrorCode, MessageKey> = {
  emailRequired: 'validation.emailRequired',
  emailInvalid: 'validation.emailInvalid',
  nameRequired: 'register.nameRequired',
  nameTooLong: 'validation.nameTooLong',
  passwordRequired: 'validation.passwordRequired',
  passwordTooShort: 'validation.passwordTooShort',
  passwordTooLong: 'validation.passwordTooLong',
  passwordNeedsLower: 'validation.passwordNeedsLower',
  passwordNeedsUpper: 'validation.passwordNeedsUpper',
  passwordNeedsDigit: 'validation.passwordNeedsDigit',
  passwordContainsEmail: 'validation.passwordContainsEmail',
  codeRequired: 'validation.codeRequired',
  codeFormat: 'validation.codeFormat',
  localeInvalid: 'validation.localeInvalid',
  timeZoneInvalid: 'validation.timeZoneInvalid',
};

export function authMessageKey(code: string | undefined): MessageKey | undefined {
  return code !== undefined && Object.prototype.hasOwnProperty.call(KEYS, code)
    ? KEYS[code as AuthErrorCode]
    : undefined;
}

export function fieldIssues(details: unknown): { field: string; code: string }[] {
  if (!Array.isArray(details)) return [];
  return details.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { field, messages } = entry as { field?: unknown; messages?: unknown };
    if (typeof field !== 'string' || !Array.isArray(messages)) return [];
    const first = messages.find((message): message is string => typeof message === 'string');
    return first === undefined ? [] : [{ field, code: first }];
  });
}
