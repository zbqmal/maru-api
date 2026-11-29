import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { DATE_ONLY_PATTERN } from '../../../lib/utils/local-date.utils';

export class GetDailyQuestionQueryDto {
  @ApiProperty({
    example: '2026-08-26',
    description:
      "The caller's local date (YYYY-MM-DD). Must currently be 'today' somewhere between UTC-12 and UTC+14.",
    type: String,
    format: 'date',
  })
  @Matches(DATE_ONLY_PATTERN, { message: 'date must be in YYYY-MM-DD format' })
  date!: string;
}

export class GenerateDailyQuestionQueryDto {
  @ApiPropertyOptional({
    example: '2026-08-27',
    description:
      'Date (YYYY-MM-DD) to generate the question for. Defaults to today (UTC). Accepts any current local date up to the last pre-generated day.',
    type: String,
    format: 'date',
  })
  @IsOptional()
  @Matches(DATE_ONLY_PATTERN, { message: 'date must be in YYYY-MM-DD format' })
  date?: string;
}
