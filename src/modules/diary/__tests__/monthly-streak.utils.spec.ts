import { calculateMonthlyStreak } from '../monthly-streak.utils';

const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe('calculateMonthlyStreak', () => {
  it('counts consecutive days ending today when today is recorded', () => {
    expect(
      calculateMonthlyStreak(
        '2026-08',
        ['2026-08-03', '2026-08-05', '2026-08-06', '2026-08-07'],
        date('2026-08-07'),
      ),
    ).toBe(3);
  });

  it('counts consecutive days ending yesterday when today is not recorded yet', () => {
    expect(
      calculateMonthlyStreak(
        '2026-08',
        ['2026-08-05', '2026-08-06'],
        date('2026-08-07'),
      ),
    ).toBe(2);
  });

  it('returns 0 when neither today nor yesterday is recorded', () => {
    expect(
      calculateMonthlyStreak('2026-08', ['2026-08-04'], date('2026-08-07')),
    ).toBe(0);
  });

  it('returns 0 on the first day of the month before recording', () => {
    expect(calculateMonthlyStreak('2026-08', [], date('2026-08-01'))).toBe(0);
  });

  it('does not count days from the previous month', () => {
    expect(
      calculateMonthlyStreak(
        '2026-08',
        ['2026-07-30', '2026-07-31', '2026-08-01', '2026-08-02'],
        date('2026-08-02'),
      ),
    ).toBe(2);
  });

  it('handles a month that ends on day 31 and leap years', () => {
    expect(
      calculateMonthlyStreak(
        '2028-02',
        ['2028-02-27', '2028-02-28', '2028-02-29'],
        date('2028-02-29'),
      ),
    ).toBe(3);
  });

  it('returns null when the month is not the month of today', () => {
    expect(
      calculateMonthlyStreak('2026-07', ['2026-07-31'], date('2026-08-01')),
    ).toBeNull();
    expect(
      calculateMonthlyStreak('2026-09', [], date('2026-08-31')),
    ).toBeNull();
  });
});
