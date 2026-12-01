import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class DeleteAccountDto {
  @ApiProperty({
    example: 'Str0ngPassword!',
    description: 'Current password, required to confirm account deletion.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  password!: string;
}
