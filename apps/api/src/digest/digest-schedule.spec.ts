import { describe, expect, it } from 'vitest';
import { localDay, nextDigestAt } from './digest-schedule';

const iso = (date: Date) => date.toISOString();

describe('digest schedule', () => {
  it('is 09:00 in the zone of the user, not in UTC', () => {
    const now = new Date('2026-06-10T00:00:00Z');
    expect(iso(nextDigestAt(now, 'Europe/Kyiv'))).toBe('2026-06-10T06:00:00.000Z');
    expect(iso(nextDigestAt(now, 'America/New_York'))).toBe('2026-06-10T13:00:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-06-09T12:00:00Z'), 'Asia/Tokyo'))).toBe('2026-06-10T00:00:00.000Z');
    expect(iso(nextDigestAt(now, 'Asia/Kolkata'))).toBe('2026-06-10T03:30:00.000Z');
  });

  it('moves to the next day once 09:00 has passed, also exactly at 09:00', () => {
    expect(iso(nextDigestAt(new Date('2026-06-10T06:00:01Z'), 'Europe/Kyiv'))).toBe('2026-06-11T06:00:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-06-10T06:00:00Z'), 'Europe/Kyiv'))).toBe('2026-06-11T06:00:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-06-10T05:59:59Z'), 'Europe/Kyiv'))).toBe('2026-06-10T06:00:00.000Z');
  });

  it('stays at 09:00 local across the spring change to summer time', () => {
    const before = nextDigestAt(new Date('2026-03-28T10:00:00Z'), 'Europe/Kyiv');
    const after = nextDigestAt(before, 'Europe/Kyiv');
    expect(iso(before)).toBe('2026-03-29T06:00:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-03-27T10:00:00Z'), 'Europe/Kyiv'))).toBe('2026-03-28T07:00:00.000Z');
    expect(iso(after)).toBe('2026-03-30T06:00:00.000Z');
  });

  it('stays at 09:00 local across the autumn change back to winter time', () => {
    expect(iso(nextDigestAt(new Date('2026-10-24T10:00:00Z'), 'Europe/Kyiv'))).toBe('2026-10-25T07:00:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-10-25T08:00:00Z'), 'Europe/Kyiv'))).toBe('2026-10-26T07:00:00.000Z');
  });

  it('handles the change day in the southern hemisphere and in the United States', () => {
    expect(iso(nextDigestAt(new Date('2026-03-07T20:00:00Z'), 'America/New_York'))).toBe('2026-03-08T13:00:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-04-04T12:00:00Z'), 'Australia/Sydney'))).toBe('2026-04-04T23:00:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-04-05T00:00:00Z'), 'Australia/Sydney'))).toBe('2026-04-05T23:00:00.000Z');
  });

  it('keeps 09:00 local in zones with a half-hour offset on both change days', () => {
    expect(iso(nextDigestAt(new Date('2026-03-07T20:00:00Z'), 'America/St_Johns'))).toBe('2026-03-08T11:30:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-10-31T20:00:00Z'), 'America/St_Johns'))).toBe('2026-11-01T12:30:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-04-04T12:00:00Z'), 'Australia/Adelaide'))).toBe('2026-04-04T23:30:00.000Z');
    expect(iso(nextDigestAt(new Date('2026-06-10T00:00:00Z'), 'Asia/Kolkata'))).toBe('2026-06-10T03:30:00.000Z');
  });

  it('measures a local day of 23 or 25 hours on change days', () => {
    const spring = localDay(new Date('2026-03-29T06:00:00Z'), 'Europe/Kyiv');
    expect(spring.date).toBe('2026-03-29');
    expect((spring.end.getTime() - spring.start.getTime()) / 3_600_000).toBe(23);
    const autumn = localDay(new Date('2026-10-25T07:00:00Z'), 'Europe/Kyiv');
    expect((autumn.end.getTime() - autumn.start.getTime()) / 3_600_000).toBe(25);
  });
});
