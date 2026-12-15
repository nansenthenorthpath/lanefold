import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BOARD_ROLES, CUSTOM_FIELD_TYPES } from '@lanefold/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class NewColumnDto {
  @ApiProperty({ example: 'In review' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @ApiPropertyOptional({ nullable: true, type: Number })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  wipLimit?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDone?: boolean;
}

export class CreateBoardDto {
  @ApiProperty({ example: 'Product roadmap' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({
    type: [NewColumnDto],
    description: 'Starting columns; the default three are used when omitted',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => NewColumnDto)
  columns?: NewColumnDto[];
}

export class UpdateBoardDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;
}

export class AddMemberDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email!: string;

  @ApiProperty({ enum: ['EDITOR', 'VIEWER'] })
  @IsIn(['EDITOR', 'VIEWER'])
  role!: 'EDITOR' | 'VIEWER';
}

export class UpdateMemberDto {
  @ApiProperty({ enum: ['EDITOR', 'VIEWER'] })
  @IsIn(['EDITOR', 'VIEWER'])
  role!: 'EDITOR' | 'VIEWER';
}

export class ColumnPreviewDto {
  @ApiProperty() name!: string;
  @ApiProperty() cardCount!: number;
  @ApiProperty({ nullable: true, type: Number }) wipLimit!: number | null;
  @ApiProperty() isDone!: boolean;
}

export class BoardSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: BOARD_ROLES }) role!: string;
  @ApiProperty() memberCount!: number;
  @ApiProperty({ type: [ColumnPreviewDto] }) columns!: ColumnPreviewDto[];
  @ApiProperty() cardCount!: number;
  @ApiProperty() wipAlert!: boolean;
  @ApiProperty({ nullable: true, type: String }) lastActivityAt!: string | null;
}

export class ColumnDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() position!: string;
  @ApiProperty({ nullable: true, type: Number }) wipLimit!: number | null;
  @ApiProperty() cardCount!: number;
  @ApiProperty() isDone!: boolean;
}

export class MemberDto {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: BOARD_ROLES }) role!: string;
}

export class LabelDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() color!: string;
}

export class CustomFieldDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: CUSTOM_FIELD_TYPES }) type!: string;
  @ApiPropertyOptional({ type: [String], nullable: true }) options!: string[] | null;
}

export class BoardDetailDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: BOARD_ROLES }) role!: string;
  @ApiProperty({ type: [ColumnDto] }) columns!: ColumnDto[];
  @ApiProperty({ type: [MemberDto] }) members!: MemberDto[];
  @ApiProperty({ type: [LabelDto] }) labels!: LabelDto[];
  @ApiProperty({ type: [CustomFieldDto] }) customFields!: CustomFieldDto[];
}
