const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

export const MAX_KEY_LENGTH = 24;

const digitOf = (char: string | undefined): number => (char === undefined ? 0 : DIGITS.indexOf(char));

function midpoint(lower: string, upper: string | null): string {
  if (upper !== null) {
    let common = 0;
    while ((lower[common] ?? '0') === upper[common]) common += 1;
    if (common > 0) return upper.slice(0, common) + midpoint(lower.slice(common), upper.slice(common));
  }

  const lowerDigit = digitOf(lower[0]);
  const upperDigit = upper === null ? BASE : digitOf(upper[0]);
  if (upperDigit - lowerDigit > 1) {
    return DIGITS.charAt(Math.round((lowerDigit + upperDigit) / 2));
  }
  if (upper !== null && upper.length > 1) return upper.slice(0, 1);
  return DIGITS.charAt(lowerDigit) + midpoint(lower.slice(1), null);
}

export function keyBetween(lower: string | null, upper: string | null): string {
  if (lower !== null && upper !== null && lower >= upper) {
    throw new Error(`Cannot create a key between "${lower}" and "${upper}"`);
  }
  return midpoint(lower ?? '', upper);
}

export function needsRebalance(key: string): boolean {
  return key.length > MAX_KEY_LENGTH;
}

export function spreadKeys(count: number): string[] {
  if (count === 0) return [];
  let length = 1;
  while (BASE ** length < (count + 1) * 4) length += 1;
  const space = BASE ** length;
  const step = Math.floor(space / (count + 1));
  return Array.from({ length: count }, (_, index) => encode(step * (index + 1), length).replace(/0+$/, ''));
}

function encode(value: number, length: number): string {
  let remaining = value;
  let result = '';
  for (let place = 0; place < length; place += 1) {
    result = DIGITS.charAt(remaining % BASE) + result;
    remaining = Math.floor(remaining / BASE);
  }
  return result;
}
