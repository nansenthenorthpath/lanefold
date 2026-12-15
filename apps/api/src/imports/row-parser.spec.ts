import { detectDelimiter, neutralise, parseRow, type Mapping, type ParseContext } from './row-parser';

const context: ParseContext = {
  columnsByName: new Map([
    ['todo', 'col-todo'],
    ['done', 'col-done'],
  ]),
  defaultColumnId: null,
  membersByKey: new Map([
    ['olena@lanefold.test', 'u1'],
    ['олена шевченко', 'u1'],
  ]),
  labelsByName: new Map([
    ['bug', 'l-bug'],
    ['ui', 'l-ui'],
  ]),
  fields: [
    { key: 'points', type: 'NUMBER', options: null },
    { key: 'team', type: 'SELECT', options: ['Core', 'Web'] },
  ],
};

const mapping: Mapping = {
  title: 'Title',
  description: 'Body',
  column: 'Status',
  assignee: 'Owner',
  priority: 'Priority',
  deadline: 'Due',
  labels: 'Tags',
  externalId: 'Key',
  custom: { points: 'Points', team: 'Team' },
};

const row = (overrides: Record<string, string> = {}) => ({
  Title: 'Fix login',
  Body: 'Details',
  Status: 'Todo',
  Owner: 'olena@lanefold.test',
  Priority: 'high',
  Due: '2026-12-31',
  Tags: 'bug; ui',
  Key: 'PROJ-1',
  Points: '5',
  Team: 'Core',
  ...overrides,
});

describe('parseRow', () => {
  it('turns a complete row into a card', () => {
    const result = parseRow(row(), mapping, context);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.card).toMatchObject({
        title: 'Fix login',
        columnId: 'col-todo',
        assigneeId: 'u1',
        priority: 'HIGH',
        labelIds: ['l-bug', 'l-ui'],
        externalId: 'PROJ-1',
        custom: { points: 5, team: 'Core' },
      });
      expect(result.card.deadline?.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    }
  });

  it('reports every bad field of a row with the reason', () => {
    const result = parseRow(
      row({
        Title: '',
        Status: 'Nowhere',
        Owner: 'x@y.z',
        Priority: 'huge',
        Due: '31/12/2026',
        Tags: 'bug, nope',
        Points: 'many',
        Team: 'Ops',
      }),
      mapping,
      context,
    );
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors.map((entry) => entry.field).sort()).toEqual([
        'assignee',
        'column',
        'custom',
        'deadline',
        'labels',
        'priority',
        'title',
      ]);
  });

  it('uses the default column when the cell is empty and fails when there is none', () => {
    expect(parseRow(row({ Status: '' }), mapping, { ...context, defaultColumnId: 'col-default' })).toMatchObject({
      ok: true,
      card: { columnId: 'col-default' },
    });
    expect(parseRow(row({ Status: '' }), mapping, context)).toMatchObject({ ok: false });
  });

  it('rejects an impossible calendar date and accepts a date with a time', () => {
    expect(parseRow(row({ Due: '2026-02-31' }), mapping, context).ok).toBe(false);
    const withTime = parseRow(row({ Due: '2026-12-31T10:30:00Z' }), mapping, context);
    expect(withTime.ok && withTime.card.deadline?.toISOString()).toBe('2026-12-31T10:30:00.000Z');
  });

  it('finds people by name too, ignoring case', () => {
    expect(parseRow(row({ Owner: 'ОЛЕНА ШЕВЧЕНКО' }), mapping, context)).toMatchObject({
      ok: true,
      card: { assigneeId: 'u1' },
    });
  });

  it('leaves unmapped fields alone and records which mapped fields were present', () => {
    const result = parseRow({ Title: 'Only a title', Status: 'Done' }, { title: 'Title', column: 'Status' }, context);
    expect(result).toMatchObject({
      ok: true,
      card: { priority: 'MEDIUM', assigneeId: null, labelIds: [], custom: {} },
    });
    if (result.ok) expect([...result.touched]).toEqual(['column']);
  });

  it('keeps text that looks like a formula as plain text', () => {
    const result = parseRow(row({ Title: '=HYPERLINK("http://x")' }), mapping, context);
    expect(result.ok && result.card.title).toBe('=HYPERLINK("http://x")');
  });
});

describe('helpers', () => {
  it('detects the delimiter from the header line', () => {
    expect(detectDelimiter('a,b,c')).toBe(',');
    expect(detectDelimiter('a;b;c;d')).toBe(';');
    expect(detectDelimiter('a\tb')).toBe('\t');
    expect(detectDelimiter('single')).toBe(',');
  });

  it('neutralises cells that a spreadsheet would run as formulas', () => {
    for (const bad of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tTAB']) expect(neutralise(bad)).toBe(`'${bad}`);
    expect(neutralise('plain')).toBe('plain');
    expect(neutralise('12-3')).toBe('12-3');
  });
});
