import { parseSearchQuery, tokenize } from './search-query';

const fields = [
  { key: 'team', type: 'SELECT', options: ['A', 'B'] },
  { key: 'points', type: 'NUMBER', options: null },
  { key: 'due', type: 'DATE', options: null },
];

describe('tokenize', () => {
  it('lowercases, splits on punctuation and drops one-letter words', () => {
    expect(tokenize('Платіжка, API! a')).toEqual(['платіжка', 'api']);
  });

  it('removes duplicates and limits the number of words', () => {
    expect(tokenize('aa aa bb')).toEqual(['aa', 'bb']);
    expect(tokenize('a1 b2 c3 d4 e5 f6 g7 h8 i9 j0')).toHaveLength(8);
  });
});

describe('parseSearchQuery', () => {
  const id = '4e1fb5ac-6a7f-4a4d-9a9e-0c6c53c5a7f1';

  it('reads lists, ranges and flags', () => {
    const parsed = parseSearchQuery(
      {
        q: 'login bug',
        priority: 'HIGH,URGENT',
        assignee: `${id},none`,
        label: id,
        'cf.team': 'A,B',
        'cf.points.min': '2',
        'cf.due.to': '2026-12-31',
        archived: 'true',
        limit: '25',
      },
      fields,
    );
    expect(parsed).toMatchObject({
      tokens: ['login', 'bug'],
      priorities: ['HIGH', 'URGENT'],
      assignees: [id, 'none'],
      labelIds: [id],
      includeArchived: true,
      limit: 25,
    });
    expect(parsed.custom).toEqual([
      { key: 'team', kind: 'values', values: ['A', 'B'] },
      { key: 'points', kind: 'range', min: '2', max: undefined },
      { key: 'due', kind: 'range', min: undefined, max: '2026-12-31' },
    ]);
  });

  it('rejects unknown priorities, bad ids and unknown custom fields', () => {
    expect(() => parseSearchQuery({ priority: 'HUGE' }, fields)).toThrow();
    expect(() => parseSearchQuery({ label: 'x' }, fields)).toThrow();
    expect(() => parseSearchQuery({ 'cf.nope': 'x' }, fields)).toThrow();
    expect(() => parseSearchQuery({ 'cf.points.min': 'abc' }, fields)).toThrow();
    expect(() => parseSearchQuery({ limit: '1000' }, fields)).toThrow();
  });

  it('uses defaults for an empty request', () => {
    expect(parseSearchQuery({}, fields)).toMatchObject({
      q: '',
      tokens: [],
      limit: 50,
      includeArchived: false,
      custom: [],
    });
  });
});
