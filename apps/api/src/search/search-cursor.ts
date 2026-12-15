import { AppException } from '../common/errors/app-exception';

export interface Cursor {
  asOf: string;
  sort: 'relevance' | 'recent';
  key: string;
  id: string;
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeCursor(value: string): Cursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Partial<Cursor>;
    if (
      typeof parsed.asOf === 'string' &&
      typeof parsed.key === 'string' &&
      typeof parsed.id === 'string' &&
      (parsed.sort === 'relevance' || parsed.sort === 'recent') &&
      !Number.isNaN(Date.parse(parsed.asOf))
    ) {
      return parsed as Cursor;
    }
  } catch {
    // fall through to the error below
  }
  throw new AppException(400, 'INVALID_CURSOR', 'The page cursor is not valid. Start the search again');
}
