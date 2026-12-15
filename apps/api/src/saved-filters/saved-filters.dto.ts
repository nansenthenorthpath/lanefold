import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const SAVED_FILTER_LIMIT = 30;
const FIXED_KEYS = new Set([
  'q',
  'assignee',
  'priority',
  'label',
  'blocked',
  'checklist',
  'deadlineFrom',
  'deadlineTo',
  'archived',
]);
const CUSTOM_KEY = /^cf\.[A-Za-z0-9_.-]{1,80}$/;
const MAX_ENTRIES = 24;
const MAX_VALUE = 500;

export function isFilterQuery(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > MAX_ENTRIES) return false;
  return entries.every(
    ([key, item]) =>
      (FIXED_KEYS.has(key) || CUSTOM_KEY.test(key)) &&
      typeof item === 'string' &&
      item.length > 0 &&
      item.length <= MAX_VALUE,
  );
}

function IsFilterQuery(options?: ValidationOptions) {
  return (target: object, property: string) =>
    registerDecorator({
      name: 'isFilterQuery',
      target: target.constructor,
      propertyName: property,
      options: { message: 'query must be a non-empty set of known filter parameters with text values', ...options },
      validator: { validate: isFilterQuery },
    });
}

export class CreateSavedFilterDto {
  @ApiProperty() @Transform(trim) @IsString() @MinLength(1) @MaxLength(60) name!: string;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  @IsObject()
  @IsFilterQuery()
  query!: Record<string, string>;
}

export class UpdateSavedFilterDto {
  @ApiPropertyOptional() @Transform(trim) @IsOptional() @IsString() @MinLength(1) @MaxLength(60) name?: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  @IsOptional()
  @IsObject()
  @IsFilterQuery()
  query?: Record<string, string>;
}

export class SavedFilterDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) boardId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } }) query!: Record<string, string>;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}
