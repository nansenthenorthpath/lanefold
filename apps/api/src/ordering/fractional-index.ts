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

const FIRST_HEAD = 'a'.charCodeAt(0);

function integerLength(head: string): number {
  return head.charCodeAt(0) - FIRST_HEAD + 2;
}

function incrementDigits(digits: number[]): boolean {
  do {
    let place = digits.length - 1;
    while (place >= 0 && digits[place] === BASE - 1) {
      digits[place] = 0;
      place -= 1;
    }
    if (place < 0) return false;
    digits[place] = (digits[place] ?? 0) + 1;
  } while (digits[digits.length - 1] === 0);
  return true;
}

function appendKey(lower: string): string {
  const head = lower.charAt(0);
  if (head < 'a' || head > 'z') return 'a1';
  const length = integerLength(head);
  if (lower.length < length) return `${lower}1`;
  const digits = lower
    .slice(1, length)
    .split('')
    .map((char) => digitOf(char));
  if (incrementDigits(digits)) return head + digits.map((digit) => DIGITS.charAt(digit)).join('');
  if (head === 'z') return `${lower}1`;
  return String.fromCharCode(head.charCodeAt(0) + 1) + '1'.repeat(length);
}

export function keyBetween(lower: string | null, upper: string | null): string {
  if (lower !== null && upper !== null && lower >= upper) {
    throw new Error(`Cannot create a key between "${lower}" and "${upper}"`);
  }
  if (upper === null) return appendKey(lower ?? '');
  return midpoint(lower ?? '', upper);
}

export function needsRebalance(key: string): boolean {
  return key.length > MAX_KEY_LENGTH;
}

export function spreadKeys(count: number): string[] {
  if (count === 0) return [];
  let digits = 1;
  while (BASE ** digits < count * 16) digits += 1;
  const head = String.fromCharCode(FIRST_HEAD + digits - 1);
  const step = Math.floor((BASE ** digits - 1) / (count + 1));
  return Array.from({ length: count }, (_, index) => {
    const value = step * (index + 1);
    const key = head + encode(value, digits);
    return key.endsWith('0') ? head + encode(value + 1, digits) : key;
  });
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
