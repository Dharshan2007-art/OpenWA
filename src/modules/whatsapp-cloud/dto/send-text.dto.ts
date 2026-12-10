import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength, Matches } from 'class-validator';

export class SendCloudTextDto {
  @ApiProperty({
    description: 'Recipient WhatsApp number in international format without + (e.g. 15551234567)',
    example: '15551234567',
  })
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{7,15}$/, { message: 'to must be digits only (7-15), without + or spaces' })
  to!: string;

  @ApiProperty({ description: 'Message body', maxLength: 4096 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  body!: string;

  @ApiPropertyOptional({
    description: 'Optional client idempotency key to suppress duplicate local retries within a short window',
    maxLength: 128,
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}
