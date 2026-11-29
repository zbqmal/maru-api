import { BadRequestException } from '@nestjs/common';
import {
  addDays,
  formatDateOnly,
  getCurrentLocalDateRange,
  parseDateOnly,
  parseLocalDateOrThrow,
  toUtcDateOnly,
} from '../local-date.utils';

const at = (iso: string) => new Date(iso);

describe('local-date.utils', () => {
  describe('parseDateOnly', () => {
    it('parses a valid YYYY-MM-DD string to UTC midnight', () => {
      expect(parseDateOnly('2026-08-26')?.toISOString()).toBe(
        '2026-08-26T00:00:00.000Z',
      );
    });

    it.each([
      '2026-8-26',
      '2026-08-26T10:00:00Z',
      'not-a-date',
      '',
      '2026-02-30',
      '2026-13-01',
    ])('returns null for %p', (value) => {
      expect(parseDateOnly(value)).toBeNull();
    });
  });

  describe('toUtcDateOnly / addDays / formatDateOnly', () => {
    it('truncates to the UTC date and adds whole days', () => {
      const date = toUtcDateOnly(at('2026-12-31T23:59:59.999Z'));
      expect(formatDateOnly(date)).toBe('2026-12-31');
      expect(formatDateOnly(addDays(date, 1))).toBe('2027-01-01');
      expect(formatDateOnly(addDays(date, -1))).toBe('2026-12-30');
    });
  });

  describe('getCurrentLocalDateRange', () => {
    it.each([
      // [now (UTC), earliest local date (UTC-12), latest local date (UTC+14)]
      ['2026-11-29T00:00:00.000Z', '2026-11-28', '2026-11-29'],
      ['2026-11-29T09:59:59.999Z', '2026-11-28', '2026-11-29'],
      ['2026-11-29T10:00:00.000Z', '2026-11-28', '2026-11-30'],
      ['2026-11-29T12:00:00.000Z', '2026-11-29', '2026-11-30'],
      ['2026-11-29T23:59:59.999Z', '2026-11-29', '2026-11-30'],
    ])('at %s returns %s..%s', (now, earliest, latest) => {
      const range = getCurrentLocalDateRange(at(now));
      expect(formatDateOnly(range.earliest)).toBe(earliest);
      expect(formatDateOnly(range.latest)).toBe(latest);
    });

    it("includes Korea's local date during the UTC gap (KST 00:00-09:00)", () => {
      // 2026-11-29 03:00 KST === 2026-11-28 18:00 UTC
      const range = getCurrentLocalDateRange(at('2026-11-28T18:00:00.000Z'));
      expect(formatDateOnly(range.latest)).toBe('2026-11-29');
    });
  });

  describe('parseLocalDateOrThrow', () => {
    const now = at('2026-11-29T12:00:00.000Z'); // range 2026-11-29..2026-11-30

    it('accepts dates inside the current local date range', () => {
      expect(formatDateOnly(parseLocalDateOrThrow('2026-11-29', { now }))).toBe(
        '2026-11-29',
      );
      expect(formatDateOnly(parseLocalDateOrThrow('2026-11-30', { now }))).toBe(
        '2026-11-30',
      );
    });

    it('rejects malformed dates', () => {
      expect(() => parseLocalDateOrThrow('2026-11-31', { now })).toThrow(
        BadRequestException,
      );
    });

    it('rejects dates later than UTC+14', () => {
      expect(() => parseLocalDateOrThrow('2026-12-01', { now })).toThrow(
        BadRequestException,
      );
      expect(() =>
        parseLocalDateOrThrow('2026-12-01', { now, allowPast: true }),
      ).toThrow(BadRequestException);
    });

    it('rejects past dates unless allowPast is set', () => {
      expect(() => parseLocalDateOrThrow('2026-11-28', { now })).toThrow(
        BadRequestException,
      );
      expect(
        formatDateOnly(
          parseLocalDateOrThrow('2025-01-01', { now, allowPast: true }),
        ),
      ).toBe('2025-01-01');
    });

    it('honours a custom latest date', () => {
      const latest = at('2026-12-01T00:00:00.000Z');
      expect(
        formatDateOnly(parseLocalDateOrThrow('2026-12-01', { now, latest })),
      ).toBe('2026-12-01');
    });
  });
});
