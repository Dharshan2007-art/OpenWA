import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CloudTemplateLanguageDto {
  @ApiProperty({ example: 'en_US' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  code!: string;
}

export class SendCloudTemplateDto {
  @ApiProperty({
    description: 'Recipient WhatsApp number in international format without +',
    example: '15551234567',
  })
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{7,15}$/, { message: 'to must be digits only (7-15), without + or spaces' })
  to!: string;

  @ApiProperty({ description: 'Approved template name' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  name!: string;

  @ApiProperty({ type: CloudTemplateLanguageDto })
  @ValidateNested()
  @Type(() => CloudTemplateLanguageDto)
  language!: CloudTemplateLanguageDto;

  @ApiPropertyOptional({
    description: 'Template components as accepted by the Graph API (header/body/button params)',
    type: 'array',
    items: { type: 'object', additionalProperties: true },
  })
  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  components?: Record<string, unknown>[];

  @ApiPropertyOptional({ maxLength: 128 })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}
