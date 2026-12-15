import { catalogEntries, catalogKeys, resolve } from './translate';

describe('catalogs', () => {
  it('have the same keys in both languages', () => {
    expect(catalogKeys('uk')).toEqual(catalogKeys('en'));
  });

  it('have no empty strings and keep the same placeholders in both languages', () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    const flatten = (message: unknown): string[] =>
      typeof message === 'string' ? [message] : Object.values(message as Record<string, string>);
    const english = new Map(catalogEntries('en'));
    for (const [key, message] of catalogEntries('uk')) {
      for (const text of flatten(message)) expect(text.trim(), key).not.toBe('');
      const expected = new Set(flatten(english.get(key)).flatMap(placeholders));
      for (const text of flatten(message)) {
        for (const name of placeholders(text)) expect(expected.has(name), `${key}: {${name}}`).toBe(true);
      }
    }
  });

  it('give every Ukrainian plural message all four forms', () => {
    for (const [key, message] of catalogEntries('uk')) {
      if (typeof message === 'string') continue;
      expect(Object.keys(message).sort(), key).toEqual(['few', 'many', 'one', 'other']);
    }
  });
});

describe('resolve', () => {
  it('fills placeholders', () => {
    expect(resolve('en', 'boards.members', { count: 3 })).toBe('3 members');
  });

  it('uses the Ukrainian plural categories', () => {
    expect(resolve('uk', 'boards.members', { count: 1 })).toBe('1 учасник');
    expect(resolve('uk', 'boards.members', { count: 2 })).toBe('2 учасники');
    expect(resolve('uk', 'boards.members', { count: 5 })).toBe('5 учасників');
    expect(resolve('uk', 'boards.members', { count: 11 })).toBe('11 учасників');
    expect(resolve('uk', 'boards.members', { count: 21 })).toBe('21 учасник');
    expect(resolve('uk', 'boards.members', { count: 22 })).toBe('22 учасники');
    expect(resolve('uk', 'boards.members', { count: 1.5 })).toBe('1.5 учасника');
  });

  it('uses the English singular and plural', () => {
    expect(resolve('en', 'board.cards', { count: 1 })).toBe('1 card');
    expect(resolve('en', 'board.cards', { count: 0 })).toBe('0 cards');
  });
});
