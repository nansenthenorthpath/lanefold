import { neighbourKeys } from './card-move';

describe('neighbourKeys', () => {
  const column = ['a', 'b', 'c'];

  it('puts the card first when afterId is null', () => {
    expect(neighbourKeys(column, null)).toEqual({ lower: null, upper: 'a' });
  });

  it('puts the card last when afterId is undefined', () => {
    expect(neighbourKeys(column, undefined)).toEqual({ lower: 'c', upper: null });
  });

  it('puts the card between a card and the next one', () => {
    expect(neighbourKeys(column, 'a')).toEqual({ lower: 'a', upper: 'b' });
    expect(neighbourKeys(column, 'c')).toEqual({ lower: 'c', upper: null });
  });

  it('handles an empty column', () => {
    expect(neighbourKeys([], null)).toEqual({ lower: null, upper: null });
    expect(neighbourKeys([], undefined)).toEqual({ lower: null, upper: null });
  });
});
