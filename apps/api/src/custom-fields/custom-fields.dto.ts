import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CUSTOM_FIELD_TYPES } from '@lanefold/shared';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateCustomFieldDto {
  @ApiProperty({ example: 'story_points' }) @IsString() @Matches(/^[a-z][a-z0-9_]{0,39}$/) key!: string;
  @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(60) name!: string;
  @ApiProperty({ enum: CUSTOM_FIELD_TYPES }) @IsIn(CUSTOM_FIELD_TYPES) type!: string;
  @ApiPropertyOptional({ type: [String] })
  @ValidateIf((o: CreateCustomFieldDto) => o.type === 'SELECT')
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  @IsOptional({ groups: ['never'] })
  options?: string[];
}

export class UpdateCustomFieldDto {
  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ type: [String], description: 'Replaces the options of a SELECT field' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  options?: string[];
}
