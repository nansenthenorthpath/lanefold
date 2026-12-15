import type { MessageKey } from '../i18n/locales/en';

const KNOWN: Record<string, MessageKey> = {
  WIP_LIMIT_REACHED: 'bulk.reason.WIP_LIMIT_REACHED',
  BLOCKED_BY_OPEN_CARDS: 'bulk.reason.BLOCKED_BY_OPEN_CARDS',
  REFERENCE_INVALID: 'bulk.reason.REFERENCE_INVALID',
  UNCHANGED: 'bulk.reason.UNCHANGED',
  ARCHIVED: 'bulk.reason.ARCHIVED',
  ALREADY_ARCHIVED: 'bulk.reason.ALREADY_ARCHIVED',
  NOT_ARCHIVED: 'bulk.reason.NOT_ARCHIVED',
  NOT_FOUND: 'bulk.reason.NOT_FOUND',
};

export function reasonKey(reason: string): MessageKey {
  return KNOWN[reason] ?? 'bulk.reason.ERROR';
}
