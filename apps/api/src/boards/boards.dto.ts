import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BOARD_ROLES, CUSTOM_FIELD_TYPES } from '@lanefold/shared';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateBoardDto {
  @ApiProperty({ example: 'Product roadmap' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;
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

export class BoardSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: BOARD_ROLES }) role!: string;
  @ApiProperty() memberCount!: number;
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
