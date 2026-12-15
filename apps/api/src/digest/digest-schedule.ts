import { DateTime, IANAZone } from 'luxon';

export const DIGEST_HOUR = 9;

export const isValidZone = (zone: string): boolean => IANAZone.isValidZone(zone);

export function nextDigestAt(after: Date, zone: string): Date {
  const local = DateTime.fromJSDate(after, { zone });
  let candidate = local.set({ hour: DIGEST_HOUR, minute: 0, second: 0, millisecond: 0 });
  if (candidate.toMillis() <= after.getTime()) {
    candidate = local.plus({ days: 1 }).set({ hour: DIGEST_HOUR, minute: 0, second: 0, millisecond: 0 });
  }
  return candidate.toJSDate();
}

export function localDay(at: Date, zone: string): { date: string; start: Date; end: Date } {
  const local = DateTime.fromJSDate(at, { zone }).startOf('day');
  return {
    date: local.toISODate() as string,
    start: local.toJSDate(),
    end: local.plus({ days: 1 }).startOf('day').toJSDate(),
  };
}
