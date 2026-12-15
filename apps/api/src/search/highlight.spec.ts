import { buildHighlight, rangesFor, similarity } from './highlight';

describe('rangesFor', () => {
  it('marks exact, prefix and word-form matches', () => {
    const text = 'Платіжний шлюз для карток';
    expect(rangesFor(text, ['платіжка']).map(([from, to]) => text.slice(from, to))).toEqual(['Платіжний']);
    expect(rangesFor(text, ['картка']).map(([from, to]) => text.slice(from, to))).toEqual(['карток']);
  });

  it('marks words with a typo', () => {
    const text = 'Authorization of the user';
    expect(rangesFor(text, ['autorization']).map(([from, to]) => text.slice(from, to))).toEqual(['Authorization']);
  });

  it('does not mark unrelated words', () => {
    expect(rangesFor('Delete the old cache', ['payment'])).toEqual([]);
  });
});

describe('buildHighlight', () => {
  it('returns nothing without a query', () => {
    expect(buildHighlight('Title', 'Body', [])).toEqual({ title: [], snippet: '', snippetRanges: [] });
  });

  it('builds a snippet around the first match with ranges relative to it', () => {
    const description = `${'lorem '.repeat(30)}payment failed for the customer`;
    const result = buildHighlight('Checkout', description, ['payment']);
    const [from, to] = result.snippetRanges[0] ?? [0, 0];
    expect(result.snippet.slice(from, to)).toBe('payment');
    expect(result.snippet.length).toBeLessThanOrEqual(160);
  });
});

describe('similarity', () => {
  it('is 1 for equal words and low for different ones', () => {
    expect(similarity('payment', 'payment')).toBe(1);
    expect(similarity('payment', 'zebra')).toBeLessThan(0.2);
  });
});
