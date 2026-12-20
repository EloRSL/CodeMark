import { describe, expect, it } from 'vitest';
import { existsInLjubljana, formatLjubljanaDateTime, parseLjubljanaDateTime } from './dateTime';

describe('Europe/Ljubljana date-time conversion', () => {
  it('formats UTC values in winter and summer local time', () => {
    expect(formatLjubljanaDateTime('2026-01-15T09:00:00.000Z')).toBe('2026-01-15T10:00');
    expect(formatLjubljanaDateTime('2026-07-15T09:00:00.000Z')).toBe('2026-07-15T11:00');
  });

  it('round-trips an unambiguous local date-time across daylight-saving offsets', () => {
    expect(parseLjubljanaDateTime('2026-01-15T10:00')).toBe('2026-01-15T09:00:00.000Z');
    expect(parseLjubljanaDateTime('2026-07-15T11:00')).toBe('2026-07-15T09:00:00.000Z');
  });

  it('uses the earlier instant for an ambiguous fall-back time', () => {
    expect(parseLjubljanaDateTime('2026-10-25T02:30')).toBe('2026-10-25T00:30:00.000Z');
  });

  it('rejects nonexistent spring-forward local times and impossible dates', () => {
    for (const value of ['2027-03-28T02:30', '2026-02-30T10:00']) {
      expect(() => parseLjubljanaDateTime(value)).toThrow('The local date and time is invalid');
    }
  });

  it('rejects values with text around a local date-time', () => {
    for (const value of ['x2026-12-03T10:00', '2026-12-03T10:00x']) {
      expect(() => parseLjubljanaDateTime(value)).toThrow('Expected a local date and time');
    }
  });

  it('tells whether a local time happens in Ljubljana', () => {
    expect(existsInLjubljana('2027-03-28T02:30')).toBe(false);
    expect(existsInLjubljana('2027-03-28T03:30')).toBe(true);
    expect(existsInLjubljana('2026-10-25T02:30')).toBe(true);
    expect(existsInLjubljana('20270-01-10T10:00')).toBe(true); // a typing mistake, not a crash
  });
});
