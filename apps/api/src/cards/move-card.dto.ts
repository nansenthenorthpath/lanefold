import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsUUID, ValidateIf } from 'class-validator';

export class MoveCardDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  columnId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    type: String,
    nullable: true,
    description: 'Place the card after this card; null puts it first; omitted puts it last',
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID()
  afterId?: string | null;
}
