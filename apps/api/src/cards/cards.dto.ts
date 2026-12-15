import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PRIORITIES } from '@lanefold/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateCardDto {
  @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(300) title!: string;
  @ApiProperty({ format: 'uuid' }) @IsUUID() columnId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20000) description?: string;
  @ApiPropertyOptional({ format: 'uuid', type: String, nullable: true })
  @ValidateIf((_, v) => v != null)
  @IsUUID()
  assigneeId?: string | null;
  @ApiPropertyOptional({ enum: PRIORITIES }) @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @ApiPropertyOptional({ type: String, nullable: true }) @ValidateIf((_, v) => v != null) @IsDateString() deadline?:
    string | null;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID('all', { each: true })
  labelIds?: string[];
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() custom?: Record<
    string,
    unknown
  >;
}

export class UpdateCardDto {
  @ApiProperty({ description: 'The version the client last saw' }) @IsInt() @Min(1) version!: number;
  @ApiPropertyOptional() @Transform(trim) @IsOptional() @IsString() @MinLength(1) @MaxLength(300) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20000) description?: string;
  @ApiPropertyOptional({ format: 'uuid', type: String, nullable: true })
  @ValidateIf((_, v) => v != null)
  @IsUUID()
  assigneeId?: string | null;
  @ApiPropertyOptional({ enum: PRIORITIES }) @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @ApiPropertyOptional({ type: String, nullable: true }) @ValidateIf((_, v) => v != null) @IsDateString() deadline?:
    string | null;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID('all', { each: true })
  labelIds?: string[];
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description: 'Values to merge; null clears a value',
  })
  @IsOptional()
  @IsObject()
  custom?: Record<string, unknown>;
}

export class CardDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) boardId!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) columnId!: string | null;
  @ApiProperty() title!: string;
  @ApiProperty() description!: string;
  @ApiProperty() position!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) assigneeId!: string | null;
  @ApiProperty({ enum: PRIORITIES }) priority!: string;
  @ApiProperty({ nullable: true, type: String }) deadline!: string | null;
  @ApiProperty({ type: [String] }) labelIds!: string[];
  @ApiProperty({ type: 'object', additionalProperties: true }) custom!: Record<string, unknown>;
  @ApiProperty() version!: number;
  @ApiProperty({ nullable: true, type: String }) archivedAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiProperty({ description: 'Number of checklist items' }) checklistTotal!: number;
  @ApiProperty({ description: 'Number of checked checklist items' }) checklistDone!: number;
  @ApiProperty({ description: 'Blockers that are not archived and not in a completing column' }) openBlockers!: number;
  @ApiProperty({ description: 'How many cards this card blocks' }) blocks!: number;
}

export class ActivityItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() kind!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) actorId!: string | null;
  @ApiProperty({ nullable: true, type: String, description: 'For example "bulk" or "automation: <rule name>"' })
  source!: string | null;
  @ApiProperty({ type: 'object', additionalProperties: true }) changes!: Record<string, unknown>;
  @ApiProperty() createdAt!: string;
}

export class ActivityPageDto {
  @ApiProperty({ type: [ActivityItemDto] }) items!: ActivityItemDto[];
  @ApiProperty({ nullable: true, type: String, description: 'Pass as `cursor` to get the next, older page' })
  nextCursor!: string | null;
}

export class ActivityQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cursor?: string;
}
