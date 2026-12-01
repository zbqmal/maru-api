import { calculateMonthlyStreak } from '../monthly-streak.utils';
import { ApiProperty } from '@nestjs/swagger';

export class MonthlyActivityResponseDto {
  @ApiProperty({ example: '2026-08', format: 'month' })
  month!: string;

  @ApiProperty({
    type: String,
    format: 'date',
    isArray: true,
    description: 'Dates on which the current user recorded a diary entry.',
  })
  recordedDates!: string[];

  @ApiProperty({
    type: String,
    format: 'date',
    isArray: true,
    description: 'Dates on which every current group member recorded.',
  })
  allMembersRecordedDates!: string[];

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 3,
    description:
      'Consecutive days the current user recorded, ending today (or yesterday when today is not recorded yet) and never crossing into the previous month. Null unless `today` was provided and falls inside `month`.',
  })
  currentStreak!: number | null;
}

export interface MonthlyActivityRow {
  date: string;
  currentUserRecorded: boolean;
  allMembersRecorded: boolean;
}

export function toMonthlyActivityResponseDto(
  month: string,
  rows: MonthlyActivityRow[],
  today: Date | null = null,
): MonthlyActivityResponseDto {
  const recordedDates = rows
    .filter((row) => row.currentUserRecorded)
    .map((row) => row.date);

  return {
    month,
    recordedDates,
    allMembersRecordedDates: rows
      .filter((row) => row.allMembersRecorded)
      .map((row) => row.date),
    currentStreak: today
      ? calculateMonthlyStreak(month, recordedDates, today)
      : null,
  };
}
