import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, MaxLength } from 'class-validator';

export class RetryBatchDto {
  @ApiProperty({
    description: 'Recipient chatIds to retry. Each must be a FAILED entry on the named batch; anything else is rejected.',
    type: [String],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  chatIds!: string[];
}