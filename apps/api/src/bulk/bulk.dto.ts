import { ApiProperty } from '@nestjs/swagger';
import { IsObject } from 'class-validator';

export class BulkRequestDto {
  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'Either { ids: string[] } or { filter: <the same query parameters as the card search> }',
  })
  @IsObject()
  selection!: Record<string, unknown>;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description:
      'One of { type: "assign", assigneeId }, { type: "priority", priority }, { type: "labels", add, remove }, { type: "move", columnId }, { type: "archive" }, { type: "restore" }',
  })
  @IsObject()
  action!: Record<string, unknown>;
}

export class SkippedItemDto {
  @ApiProperty({ format: 'uuid' }) cardId!: string;
  @ApiProperty({ nullable: true, type: String }) title!: string | null;
  @ApiProperty() reason!: string;
}

export class BulkJobDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED'] }) status!: string;
  @ApiProperty({ type: 'object', additionalProperties: true }) action!: Record<string, unknown>;
  @ApiProperty() total!: number;
  @ApiProperty() processed!: number;
  @ApiProperty() changed!: number;
  @ApiProperty() skipped!: number;
  @ApiProperty({ nullable: true, type: String }) error!: string | null;
  @ApiProperty() background!: boolean;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ nullable: true, type: String }) finishedAt!: string | null;
  @ApiProperty({ type: [SkippedItemDto], description: 'The first skipped cards with the reason for each' })
  skippedSample!: SkippedItemDto[];
}

export class SkippedPageDto {
  @ApiProperty({ type: [SkippedItemDto] }) items!: SkippedItemDto[];
  @ApiProperty({ nullable: true, type: String }) nextCursor!: string | null;
}
