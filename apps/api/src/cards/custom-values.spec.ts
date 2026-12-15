import { validateCustomValues } from './custom-values';

const fields = [
  { key: 'points', type: 'NUMBER', options: null },
  { key: 'team', type: 'SELECT', options: ['Platform', 'Growth'] },
  { key: 'due', type: 'DATE', options: null },
  { key: 'customer', type: 'TEXT', options: null },
] as const;

const run = (values: Record<string, unknown>) => validateCustomValues([...fields], values);

describe('validateCustomValues', () => {
  it('accepts values of the right type', () => {
    expect(run({ points: 5, team: 'Growth', due: '2026-12-31', customer: 'ACME' })).toEqual({
      points: 5,
      team: 'Growth',
      due: '2026-12-31',
      customer: 'ACME',
    });
  });

  it('rejects an unknown key', () => {
    expect(() => run({ nope: 1 })).toThrow(/nope/);
  });

  it('rejects wrong types', () => {
    expect(() => run({ points: '5' })).toThrow(/points/);
    expect(() => run({ points: Number.POSITIVE_INFINITY })).toThrow(/points/);
    expect(() => run({ customer: 12 })).toThrow(/customer/);
  });

  it('rejects an option that is not in the list', () => {
    expect(() => run({ team: 'Other' })).toThrow(/team/);
  });

  it('rejects impossible dates', () => {
    expect(() => run({ due: '2026-02-31' })).toThrow(/due/);
    expect(() => run({ due: 'tomorrow' })).toThrow(/due/);
  });

  it('keeps null so the caller can clear a value', () => {
    expect(run({ points: null })).toEqual({ points: null });
  });
});
