import type { BoardDetail } from './board-cache';
import {
  adjustCount,
  afterIdFor,
  dropIndex,
  flatten,
  insertAfter,
  insertByPosition,
  isFull,
  patchCard,
  removeCard,
  reorderColumns,
  type Card,
  type ColumnCards,
} from './board-cache';

const card = (id: string, position: string): Card => ({
  id,
  boardId: 'b',
  columnId: 'c',
  title: id,
  description: '',
  position,
  assigneeId: null,
  priority: 'MEDIUM',
  deadline: null,
  labelIds: [],
  custom: {},
  version: 1,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  openBlockers: 0,
  blocks: 0,
});

const data = (pages: Card[][], more = false): ColumnCards => ({
  pages: pages.map((items, index) => ({ items, nextCursor: more && index === pages.length - 1 ? 'next' : null })),
  pageParams: pages.map((_, index) => (index === 0 ? undefined : `p${index}`)),
});

const ids = (value: ColumnCards) => flatten(value).map((item) => item.id);

describe('insertAfter', () => {
  const base = data([[card('a', 'b'), card('b', 'd')], [card('c', 'f')]]);

  it('inserts first, after a card in any page, and last', () => {
    expect(ids(insertAfter(base, card('x', 'a'), null))).toEqual(['x', 'a', 'b', 'c']);
    expect(ids(insertAfter(base, card('x', 'e'), 'b'))).toEqual(['a', 'b', 'x', 'c']);
    expect(ids(insertAfter(base, card('x', 'g'), 'c'))).toEqual(['a', 'b', 'c', 'x']);
    expect(ids(insertAfter(base, card('x', 'g'), undefined))).toEqual(['a', 'b', 'c', 'x']);
  });

  it('works on an empty column', () => {
    expect(ids(insertAfter(data([]), card('x', 'm'), null))).toEqual(['x']);
    expect(ids(insertAfter(data([[]]), card('x', 'm'), undefined))).toEqual(['x']);
  });
});

describe('insertByPosition', () => {
  it('keeps position order', () => {
    const base = data([[card('a', 'b'), card('c', 'f')]]);
    expect(ids(insertByPosition(base, card('b', 'd')))).toEqual(['a', 'b', 'c']);
    expect(ids(insertByPosition(base, card('z', 'z')))).toEqual(['a', 'c', 'z']);
  });

  it('ignores a card that is already there and one that belongs to an unloaded page', () => {
    const base = data([[card('a', 'b')]], true);
    expect(insertByPosition(base, card('a', 'b'))).toBe(base);
    expect(ids(insertByPosition(base, card('z', 'z')))).toEqual(['a']);
  });
});

describe('removeCard, patchCard and counters', () => {
  it('removes and patches a card', () => {
    const base = data([[card('a', 'b'), card('b', 'd')]]);
    expect(ids(removeCard(base, 'a'))).toEqual(['b']);
    expect(flatten(patchCard(base, 'b', { title: 'New' }))[1]?.title).toBe('New');
  });

  it('adjusts a column counter and never goes below zero', () => {
    const board: BoardDetail = {
      id: 'b',
      name: 'B',
      role: 'OWNER',
      columns: [{ id: 'c', name: 'C', position: 'a', wipLimit: 2, cardCount: 1, isDone: false }],
      members: [],
      labels: [],
      customFields: [],
    };
    expect(adjustCount(board, 'c', 1).columns[0]?.cardCount).toBe(2);
    expect(adjustCount(board, 'c', -5).columns[0]?.cardCount).toBe(0);
  });
});

describe('drop helpers', () => {
  it('computes the card to place after', () => {
    const list = [card('a', 'b'), card('b', 'd'), card('c', 'f')];
    expect(afterIdFor(list, 0)).toBeNull();
    expect(afterIdFor(list, 1)).toBe('a');
    expect(afterIdFor(list, 3)).toBe('c');
    expect(afterIdFor(list, 99)).toBe('c');
    expect(afterIdFor([], 2)).toBeNull();
  });

  it('turns a scroll offset into a slot', () => {
    expect(dropIndex(0, 96, 10)).toBe(0);
    expect(dropIndex(100, 96, 10)).toBe(1);
    expect(dropIndex(150, 96, 10)).toBe(2);
    expect(dropIndex(5000, 96, 10)).toBe(10);
    expect(dropIndex(-40, 96, 10)).toBe(0);
  });

  it('detects a full column', () => {
    expect(isFull({ id: 'c', name: 'C', position: 'a', wipLimit: 3, cardCount: 3, isDone: false })).toBe(true);
    expect(isFull({ id: 'c', name: 'C', position: 'a', wipLimit: 3, cardCount: 2, isDone: false })).toBe(false);
    expect(isFull({ id: 'c', name: 'C', position: 'a', wipLimit: null, cardCount: 900, isDone: false })).toBe(false);
  });

  it('reorders columns', () => {
    const column = (id: string) => ({ id, name: id, position: id, wipLimit: null, cardCount: 0, isDone: false });
    const columns = [column('a'), column('b'), column('c')];
    expect(reorderColumns(columns, 'a', 'c').map((item) => item.id)).toEqual(['b', 'c', 'a']);
    expect(reorderColumns(columns, 'c', null).map((item) => item.id)).toEqual(['c', 'a', 'b']);
    expect(reorderColumns(columns, 'b', 'a').map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });
});
