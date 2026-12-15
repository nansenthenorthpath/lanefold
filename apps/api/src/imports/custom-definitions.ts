import type { CustomField } from '@prisma/client';
import type { FieldDefinition } from '../cards/custom-values';

export const customFieldsToDefinitions = (fields: CustomField[]): FieldDefinition[] =>
  fields.map((field) => ({ key: field.key, type: field.type, options: field.options }));
