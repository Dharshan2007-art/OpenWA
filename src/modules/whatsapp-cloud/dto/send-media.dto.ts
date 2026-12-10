import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUrl, Matches, MaxLength, ValidateIf } from 'class-validator';

export const CLOUD_MEDIA_TYPES = ['image', 'document', 'audio', 'video', 'sticker'] as const;
export type CloudMediaType = (typeof CLOUD_MEDIA_TYPES)[number];

export class SendCloudMediaDto {
  @ApiProperty({
    description: 'Recipient WhatsApp number in international format without +',
    example: '15551234567',
  })
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{7,15}$/, { message: 'to must be digits only (7-15), without + or spaces' })
  to!: string;

  @ApiProperty({ enum: CLOUD_MEDIA_TYPES })
  @IsString()
  @IsIn([...CLOUD_MEDIA_TYPES])
  type!: CloudMediaType;

  @ApiPropertyOptional({
    description: 'HTTPS URL of the media (required when mediaId is omitted)',
  })
  @ValidateIf(o => !o.mediaId)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  link?: string;

  @ApiPropertyOptional({
    description: 'Uploaded Graph media id (required when link is omitted)',
  })
  @ValidateIf(o => !o.link)
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  mediaId?: string;

  @ApiPropertyOptional({ description: 'Caption (image/video/document)', maxLength: 1024 })
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  caption?: string;

  @ApiPropertyOptional({ description: 'Filename for document messages', maxLength: 256 })
  @IsOptional()
  @IsString()
  @MaxLength(256)
  filename?: string;

  @ApiPropertyOptional({ maxLength: 128 })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}
