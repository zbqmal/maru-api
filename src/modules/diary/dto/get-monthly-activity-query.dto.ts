import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { DATE_ONLY_PATTERN } from '../../../lib/utils/local-date.utils';

export class GetMonthlyActivityQueryDto {
  @ApiProperty({
    example: '2026-08',
    description: 'The calendar month to retrieve in YYYY-MM format.',
    type: String,
  })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'month must be in YYYY-MM format.',
  })
  month!: string;

  @ApiPropertyOptional({
    example: '2026-08-26',
    description:
      "The user's current local date (YYYY-MM-DD). When provided and it falls inside `month`, the response includes the current monthly streak.",
    type: String,
    format: 'date',
  })
  @IsOptional()
  @Matches(DATE_ONLY_PATTERN, { message: 'today must be in YYYY-MM-DD format' })
  today?: string;
}
