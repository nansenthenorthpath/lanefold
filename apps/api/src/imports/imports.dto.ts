import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Allow, IsIn, IsObject } from 'class-validator';

export class ImportDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() filename!: string;
  @ApiProperty({ enum: ['UPLOADED', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'ROLLED_BACK'] })
  status!: string;
  @ApiProperty({ type: [String] }) headers!: string[];
  @ApiProperty({ description: 'The delimiter found in the file' }) delimiter!: string;
  @ApiProperty({
    type: 'array',
    items: { type: 'array', items: { type: 'string' } },
    description: 'The first 20 data rows, in the order of the headers',
  })
  preview!: string[][];
  @ApiProperty({ nullable: true, type: Number }) totalRows!: number | null;
  @ApiProperty() processedRows!: number;
  @ApiProperty() created!: number;
  @ApiProperty() updated!: number;
  @ApiProperty() unchanged!: number;
  @ApiProperty() failed!: number;
  @ApiProperty({ description: 'Percent of rows handled, 0 to 100' }) percent!: number;
  @ApiProperty({ nullable: true, type: String }) error!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ nullable: true, type: String }) finishedAt!: string | null;
}

export class StartImportDto {
  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description:
      'Maps card fields to header names: title, description, column, assignee, priority, deadline, labels, externalId and custom: { <fieldKey>: <header> }',
  })
  @IsObject()
  mapping!: Record<string, unknown>;

  @ApiPropertyOptional()
  @Allow()
  updateExisting?: boolean;
  @ApiPropertyOptional({ format: 'uuid', type: String, description: 'Used when a row has no column' })
  @Allow()
  defaultColumnId?: string;
}

export class CancelImportDto {
  @ApiProperty({ enum: ['keep', 'rollback'], description: 'Keep the cards imported so far or remove them' })
  @IsIn(['keep', 'rollback'])
  mode!: 'keep' | 'rollback';
}

export class ImportErrorDto {
  @ApiProperty() row!: number;
  @ApiProperty() field!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ type: [String] }) values!: string[];
}

export class ImportErrorPageDto {
  @ApiProperty({ type: [ImportErrorDto] }) items!: ImportErrorDto[];
  @ApiProperty({ nullable: true, type: String }) nextCursor!: string | null;
  @ApiProperty() total!: number;
}
