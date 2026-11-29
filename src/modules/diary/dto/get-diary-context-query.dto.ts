import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { DATE_ONLY_PATTERN } from '../../../lib/utils/local-date.utils';

export class GetDiaryContextQueryDto {
  @ApiProperty({
    example: '2026-08-26',
    description: "The diary date in the user's local timezone (YYYY-MM-DD).",
    type: String,
    format: 'date',
  })
  @Matches(DATE_ONLY_PATTERN, { message: 'date must be in YYYY-MM-DD format' })
  date!: string;
}
