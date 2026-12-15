import { describe, expect, it } from 'vitest';
import { buildMapping, guessMapping, problems } from './import-model';

describe('import mapping', () => {
  it('guesses columns from common header names in both languages', () => {
    expect(guessMapping(['Key', 'Title', 'Status', 'Owner', 'Due', 'Tags'])).toEqual({
      externalId: 'Key',
      title: 'Title',
      column: 'Status',
      assignee: 'Owner',
      deadline: 'Due',
      labels: 'Tags',
    });
    expect(guessMapping(['Назва', 'Статус', 'Опис'])).toEqual({
      title: 'Назва',
      column: 'Статус',
      description: 'Опис',
    });
  });

  it('never maps one header to two fields', () => {
    const guess = guessMapping(['Name']);
    expect(Object.values(guess)).toEqual(['Name']);
  });

  it('builds the request mapping without empty entries', () => {
    expect(buildMapping({ fields: { title: 'Title', column: '' }, custom: { points: 'Pts', team: '' } })).toEqual({
      title: 'Title',
      custom: { points: 'Pts' },
    });
  });

  it('reports what blocks the start', () => {
    expect(problems({ fields: {}, custom: {} }, '', false)).toEqual(['title', 'column']);
    expect(problems({ fields: { title: 'T' }, custom: {} }, 'col', true)).toEqual(['key']);
    expect(problems({ fields: { title: 'T', column: 'S', externalId: 'K' }, custom: {} }, '', true)).toEqual([]);
  });
});
