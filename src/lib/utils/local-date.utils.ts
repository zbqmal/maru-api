import { BadRequestException } from '@nestjs/common';

/**
 * Helpers for "local calendar dates" (YYYY-MM-DD) sent by clients.
 *
 * Clients always send the user's local date. Every date-only value is stored
 * and compared as a `Date` at UTC midnight, which is how Prisma maps
 * PostgreSQL `DATE` columns.
 *
 * Real-world UTC offsets range from UTC-12 to UTC+14, so at any instant the
 * set of dates that are "today" somewhere on Earth is the UTC date of
 * (now - 12h) through the UTC date of (now + 14h). Dates outside that window
 * cannot be anyone's current local date.
 */

export const MIN_UTC_OFFSET_HOURS = -12;
export const MAX_UTC_OFFSET_HOURS = 14;

export const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface DateRange {
  earliest: Date;
  latest: Date;
}

/** Returns the UTC calendar date of `date` as a Date at UTC midnight. */
export function toUtcDateOnly(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Formats a date-only value as YYYY-MM-DD. */
export function formatDateOnly(date: Date): string {
  return date.toISOString().split('T')[0];
}

/**
 * Parses a strict YYYY-MM-DD string into a Date at UTC midnight.
 * Returns null for malformed strings or impossible dates (e.g. 2026-02-30).
 */
export function parseDateOnly(value: string): Date | null {
  if (!DATE_ONLY_PATTERN.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(date.getTime()) || formatDateOnly(date) !== value) {
    return null;
  }

  return date;
}

/**
 * The range of dates that are currently "today" somewhere between
 * UTC-12 and UTC+14 (inclusive on both ends).
 */
export function getCurrentLocalDateRange(now: Date = new Date()): DateRange {
  return {
    earliest: toUtcDateOnly(
      new Date(now.getTime() + MIN_UTC_OFFSET_HOURS * HOUR_MS),
    ),
    latest: toUtcDateOnly(
      new Date(now.getTime() + MAX_UTC_OFFSET_HOURS * HOUR_MS),
    ),
  };
}

export interface ParseLocalDateOptions {
  /**
   * When true, any date up to the latest current local date is accepted
   * (used for reading history). When false, only dates that are currently
   * "today" somewhere on Earth are accepted (used for writing today's data).
   */
  allowPast?: boolean;
  /** Overrides the latest accepted date. Defaults to the latest current local date. */
  latest?: Date;
  now?: Date;
  fieldName?: string;
}

/**
 * Parses a client-supplied local date and validates it against the
 * UTC-12..UTC+14 window. Throws BadRequestException when invalid.
 */
export function parseLocalDateOrThrow(
  value: string,
  options: ParseLocalDateOptions = {},
): Date {
  const { allowPast = false, now = new Date(), fieldName = 'date' } = options;
  const date = parseDateOnly(value);

  if (!date) {
    throw new BadRequestException(
      `${fieldName} must be a valid date in YYYY-MM-DD format.`,
    );
  }

  const range = getCurrentLocalDateRange(now);
  const latest = options.latest ?? range.latest;

  if (date.getTime() > latest.getTime()) {
    throw new BadRequestException(
      `${fieldName} must not be later than ${formatDateOnly(latest)}.`,
    );
  }

  if (!allowPast && date.getTime() < range.earliest.getTime()) {
    throw new BadRequestException(
      `${fieldName} must be a current local date (between ${formatDateOnly(
        range.earliest,
      )} and ${formatDateOnly(latest)}).`,
    );
  }

  return date;
}
