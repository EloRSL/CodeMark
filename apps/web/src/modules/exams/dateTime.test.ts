import { describe, expect, it } from 'vitest';
import { formatLjubljanaDateTime, parseLjubljanaDateTime } from './dateTime';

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

  it('rejects nonexistent spring-forward local times', () => {
    expect(() => parseLjubljanaDateTime('2027-03-28T02:30')).toThrow(
      'The local date and time is invalid',
    );
  });

  it('rejects values with text around a local date-time', () => {
    expect(() => parseLjubljanaDateTime('x2026-12-03T10:00')).toThrow(
      'Expected a local date and time',
    );
  });
});
