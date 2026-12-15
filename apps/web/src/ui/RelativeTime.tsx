import { useI18n } from '../i18n/i18n';

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

export function relative(value: Date, locale: string, now = Date.now()): string {
  const seconds = Math.round((value.getTime() - now) / 1000);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(0, 'second');
}

export function RelativeTime({ value }: { value: string | Date }) {
  const { locale } = useI18n();
  const date = typeof value === 'string' ? new Date(value) : value;
  const absolute = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(date);
  return (
    <time dateTime={date.toISOString()} title={absolute}>
      {relative(date, locale)}
    </time>
  );
}

export function useDateFormat() {
  const { locale } = useI18n();
  return {
    day: (value: Date) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(value),
    full: (value: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(value),
  };
}
