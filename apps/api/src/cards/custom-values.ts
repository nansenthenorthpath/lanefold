import { AppException } from '../common/errors/app-exception';

export interface FieldDefinition {
  key: string;
  type: string;
  options: unknown;
}

export type CustomValues = Record<string, string | number | null>;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function invalid(key: string, why: string): AppException {
  return new AppException(422, 'CUSTOM_FIELD_INVALID', `Custom field "${key}" ${why}`, { field: key });
}

export function validateCustomValues(definitions: FieldDefinition[], values: Record<string, unknown>): CustomValues {
  const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
  const result: CustomValues = {};
  for (const [key, value] of Object.entries(values)) {
    const definition = byKey.get(key);
    if (!definition) throw invalid(key, 'does not exist on this board');
    if (value === null) {
      result[key] = null;
      continue;
    }
    switch (definition.type) {
      case 'TEXT':
        if (typeof value !== 'string' || value.length > 1000) throw invalid(key, 'must be text up to 1000 characters');
        break;
      case 'NUMBER':
        if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid(key, 'must be a finite number');
        break;
      case 'SELECT':
        if (typeof value !== 'string' || !Array.isArray(definition.options) || !definition.options.includes(value)) {
          throw invalid(key, 'must be one of the defined options');
        }
        break;
      case 'DATE':
        if (typeof value !== 'string' || !isRealDate(value)) throw invalid(key, 'must be a date like 2026-12-31');
        break;
      default:
        throw invalid(key, 'has an unknown type');
    }
    result[key] = value as string | number;
  }
  return result;
}

export function mergeCustom(current: Record<string, unknown>, changes: CustomValues): Record<string, unknown> {
  const merged = { ...current };
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) delete merged[key];
    else merged[key] = value;
  }
  return merged;
}
