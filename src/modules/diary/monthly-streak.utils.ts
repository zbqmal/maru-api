import { addDays, formatDateOnly } from '../../lib/utils/local-date.utils';

/**
 * Calculates the current user's streak scoped to a single calendar month.
 *
 * The streak counts consecutive recorded days that end on `today`, or on the
 * day before `today` when today has not been recorded yet (so the streak does
 * not reset to zero in the morning before the user writes). Counting stops at
 * the first day of the month: days in the previous month never contribute.
 *
 * Returns null when `month` is not the month containing `today`, because a
 * "current" streak is only meaningful for the current month.
 *
 * @param month Calendar month in YYYY-MM format.
 * @param recordedDates Dates (YYYY-MM-DD) on which the user recorded.
 * @param today The user's current local date as a Date at UTC midnight.
 */
export function calculateMonthlyStreak(
  month: string,
  recordedDates: readonly string[],
  today: Date,
): number | null {
  const todayValue = formatDateOnly(today);

  if (!todayValue.startsWith(`${month}-`)) {
    return null;
  }

  const recorded = new Set(recordedDates);
  let cursor = recorded.has(todayValue) ? today : addDays(today, -1);
  let streak = 0;

  while (true) {
    const value = formatDateOnly(cursor);

    if (!value.startsWith(`${month}-`) || !recorded.has(value)) {
      return streak;
    }

    streak += 1;
    cursor = addDays(cursor, -1);
  }
}
