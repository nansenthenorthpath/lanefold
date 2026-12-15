import type { Message, MessageKey } from './locales/en';
import { en } from './locales/en';
import { uk } from './locales/uk';

export type Locale = 'uk' | 'en';

export const LOCALES: readonly Locale[] = ['uk', 'en'];

const catalogs: Record<Locale, Record<MessageKey, Message>> = { en, uk };

export type Params = Record<string, string | number>;

export function resolve(locale: Locale, key: MessageKey, params: Params = {}): string {
  const message = catalogs[locale][key];
  let template: string;
  if (typeof message === 'string') {
    template = message;
  } else {
    const count = Number(params.count ?? 0);
    const category = new Intl.PluralRules(locale).select(count);
    template = message[category as keyof typeof message] ?? message.other;
  }
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}

export function catalogKeys(locale: Locale): string[] {
  return Object.keys(catalogs[locale]).sort();
}

export function catalogEntries(locale: Locale): [string, Message][] {
  return Object.entries(catalogs[locale]);
}
