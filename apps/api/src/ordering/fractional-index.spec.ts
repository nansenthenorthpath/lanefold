import { keyBetween, MAX_KEY_LENGTH, needsRebalance, spreadKeys } from './fractional-index';

const isStrictlyIncreasing = (keys: string[]) =>
  keys.every((key, index) => index === 0 || (keys[index - 1] ?? '') < key);

describe('keyBetween', () => {
  it('creates a first key for an empty list', () => {
    expect(keyBetween(null, null)).toMatch(/^[0-9A-Za-z]+$/);
  });

  it('inserts at the start', () => {
    const first = keyBetween(null, null);
    expect(keyBetween(null, first) < first).toBe(true);
  });

  it('inserts at the end', () => {
    const first = keyBetween(null, null);
    expect(keyBetween(first, null) > first).toBe(true);
  });

  it('inserts between two neighbours', () => {
    const low = keyBetween(null, null);
    const high = keyBetween(low, null);
    const middle = keyBetween(low, high);
    expect(low < middle && middle < high).toBe(true);
  });

  it('inserts between neighbours with no free character between them', () => {
    const middle = keyBetween('a', 'b');
    expect('a' < middle && middle < 'b').toBe(true);
  });

  it('refuses keys that are out of order or equal', () => {
    expect(() => keyBetween('b', 'a')).toThrow();
    expect(() => keyBetween('a', 'a')).toThrow();
  });

  it('never produces a key ending in zero', () => {
    let low: string | null = null;
    for (let step = 0; step < 200; step += 1) {
      low = keyBetween(null, low);
      expect(low.endsWith('0')).toBe(false);
    }
  });

  it('keeps order after 1000 insertions in the same spot, rebalancing when keys grow', () => {
    let keys = spreadKeys(2);
    let rebalances = 0;
    for (let step = 0; step < 1000; step += 1) {
      const next = keyBetween(keys[0] ?? null, keys[1] ?? null);
      keys.splice(1, 0, next);
      if (needsRebalance(next)) {
        keys = spreadKeys(keys.length);
        rebalances += 1;
      }
      expect(isStrictlyIncreasing(keys)).toBe(true);
    }
    expect(keys).toHaveLength(1002);
    expect(Math.max(...keys.map((key) => key.length))).toBeLessThanOrEqual(MAX_KEY_LENGTH + 1);
    expect(rebalances).toBeGreaterThan(0);
  });

  it('keeps order after 1000 insertions at the very start and at the end', () => {
    let atStart: string | null = null;
    const startKeys: string[] = [];
    for (let step = 0; step < 1000; step += 1) {
      atStart = keyBetween(null, atStart);
      startKeys.unshift(atStart);
    }
    expect(isStrictlyIncreasing(startKeys)).toBe(true);

    let atEnd: string | null = null;
    const endKeys: string[] = [];
    for (let step = 0; step < 1000; step += 1) {
      atEnd = keyBetween(atEnd, null);
      endKeys.push(atEnd);
    }
    expect(isStrictlyIncreasing(endKeys)).toBe(true);
  });
});

describe('spreadKeys', () => {
  it('returns the requested number of increasing keys', () => {
    for (const count of [0, 1, 2, 61, 62, 63, 3844, 50000]) {
      const keys = spreadKeys(count);
      expect(keys).toHaveLength(count);
      expect(isStrictlyIncreasing(keys)).toBe(true);
    }
  });

  it('leaves room before the first and after the last key', () => {
    const keys = spreadKeys(1000);
    const first = keys[0] ?? '';
    const last = keys[keys.length - 1] ?? '';
    expect(keyBetween(null, first) < first).toBe(true);
    expect(keyBetween(last, null) > last).toBe(true);
  });

  it('can insert between any two neighbours of a fresh spread', () => {
    const keys = spreadKeys(500);
    for (let index = 1; index < keys.length; index += 1) {
      const middle = keyBetween(keys[index - 1] ?? null, keys[index] ?? null);
      expect((keys[index - 1] ?? '') < middle && middle < (keys[index] ?? '')).toBe(true);
    }
  });
});
