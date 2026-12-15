import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Allow, IsObject } from 'class-validator';

export class RuleBodyDto {
  @ApiProperty({ example: 'Clean up when done' })
  @Allow()
  name!: string;

  @ApiPropertyOptional()
  @Allow()
  enabled?: boolean;
  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'One of card.created, card.moved {columnId?}, card.field_changed {field?}, deadline.reached',
  })
  @IsObject()
  trigger!: Record<string, unknown>;
  @ApiPropertyOptional({ type: [Object] })
  @Allow()
  conditions?: Record<string, unknown>[];

  @ApiProperty({ type: [Object] })
  @Allow()
  actions!: Record<string, unknown>[];
}

export class RulePatchDto {
  @ApiPropertyOptional()
  @Allow()
  name?: string;

  @ApiPropertyOptional()
  @Allow()
  enabled?: boolean;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @Allow()
  trigger?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [Object] })
  @Allow()
  conditions?: Record<string, unknown>[];

  @ApiPropertyOptional({ type: [Object] })
  @Allow()
  actions?: Record<string, unknown>[];
}

export class RuleDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() enabled!: boolean;
  @ApiProperty({ type: 'object', additionalProperties: true }) trigger!: Record<string, unknown>;
  @ApiProperty({ type: [Object] }) conditions!: Record<string, unknown>[];
  @ApiProperty({ type: [Object] }) actions!: Record<string, unknown>[];
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}

export class RunDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) ruleId!: string | null;
  @ApiProperty() ruleName!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) cardId!: string | null;
  @ApiProperty({ nullable: true, type: String }) cardTitle!: string | null;
  @ApiProperty() triggerType!: string;
  @ApiProperty({ enum: ['QUEUED', 'RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED'] }) status!: string;
  @ApiProperty() depth!: number;
  @ApiProperty({ nullable: true, type: String }) error!: string | null;
  @ApiProperty({ type: [Object] }) results!: Record<string, unknown>[];
  @ApiProperty() createdAt!: string;
  @ApiProperty({ nullable: true, type: String }) finishedAt!: string | null;
}

export class RunPageDto {
  @ApiProperty({ type: [RunDto] }) items!: RunDto[];
  @ApiProperty({ nullable: true, type: String }) nextCursor!: string | null;
}
