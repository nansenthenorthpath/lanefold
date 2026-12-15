import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const CHECKLIST_LIMIT = 100;

export class CreateChecklistItemDto {
  @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(300) text!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    type: String,
    nullable: true,
    description: 'Place after this item; null puts it first; omitted puts it last',
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID()
  afterId?: string | null;
}

export class UpdateChecklistItemDto {
  @ApiPropertyOptional() @Transform(trim) @IsOptional() @IsString() @MinLength(1) @MaxLength(300) text?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() done?: boolean;

  @ApiPropertyOptional({
    format: 'uuid',
    type: String,
    nullable: true,
    description: 'Move after this item; null moves it first',
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUUID()
  afterId?: string | null;
}

export class ChecklistItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() text!: string;
  @ApiProperty() done!: boolean;
  @ApiProperty() position!: string;
}

export class ChecklistDto {
  @ApiProperty({ type: [ChecklistItemDto] }) items!: ChecklistItemDto[];
  @ApiProperty() total!: number;
  @ApiProperty() done!: number;
}
