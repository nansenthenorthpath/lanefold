import type { InfiniteData } from '@tanstack/react-query';
import type { Schemas } from '@lanefold/api-types';

export type Card = Schemas['CardDto'];
export type Column = Schemas['ColumnDto'];
export type BoardDetail = Schemas['BoardDetailDto'];

export interface CardPage {
  items: Card[];
  nextCursor: string | null;
}

export type ColumnCards = InfiniteData<CardPage, string | undefined>;

export function flatten(data: ColumnCards | undefined): Card[] {
  return data ? data.pages.flatMap((page) => page.items) : [];
}

export function hasMore(data: ColumnCards | undefined): boolean {
  return (data?.pages.at(-1)?.nextCursor ?? null) !== null;
}

export function removeCard(data: ColumnCards, cardId: string): ColumnCards {
  return {
    ...data,
    pages: data.pages.map((page) => ({ ...page, items: page.items.filter((card) => card.id !== cardId) })),
  };
}

export function patchCard(data: ColumnCards, cardId: string, patch: Partial<Card>): ColumnCards {
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((card) => (card.id === cardId ? { ...card, ...patch } : card)),
    })),
  };
}

function insertAt(data: ColumnCards, index: number, card: Card): ColumnCards {
  let remaining = index;
  const lastPage = data.pages.length - 1;
  const pages = data.pages.map((page, pageIndex) => {
    if (remaining < 0) return page;
    if (remaining <= page.items.length && (remaining < page.items.length || pageIndex === lastPage)) {
      const items = [...page.items.slice(0, remaining), card, ...page.items.slice(remaining)];
      remaining = -1;
      return { ...page, items };
    }
    remaining -= page.items.length;
    return page;
  });
  return { ...data, pages };
}

export function insertAfter(data: ColumnCards, card: Card, afterId: string | null | undefined): ColumnCards {
  const items = flatten(data);
  if (data.pages.length === 0)
    return { ...data, pages: [{ items: [card], nextCursor: null }], pageParams: [undefined] };
  if (afterId === null) return insertAt(data, 0, card);
  if (afterId === undefined) return insertAt(data, items.length, card);
  const index = items.findIndex((item) => item.id === afterId);
  return insertAt(data, index === -1 ? items.length : index + 1, card);
}

export function insertByPosition(data: ColumnCards, card: Card): ColumnCards {
  const items = flatten(data);
  if (items.some((item) => item.id === card.id)) return data;
  const next = items.findIndex((item) => item.position > card.position);
  if (next === -1) return hasMore(data) ? data : insertAt(data, items.length, card);
  return insertAt(data, next, card);
}

export function afterIdFor(siblings: Card[], insertIndex: number): string | null {
  return insertIndex <= 0 ? null : (siblings[Math.min(insertIndex, siblings.length) - 1]?.id ?? null);
}

export function dropIndex(offset: number, itemSize: number, count: number): number {
  return Math.max(0, Math.min(count, Math.round(offset / itemSize)));
}

export function adjustCount(board: BoardDetail, columnId: string, delta: number): BoardDetail {
  return {
    ...board,
    columns: board.columns.map((column) =>
      column.id === columnId ? { ...column, cardCount: Math.max(0, column.cardCount + delta) } : column,
    ),
  };
}

export function isFull(column: Column): boolean {
  return column.wipLimit !== null && column.cardCount >= column.wipLimit;
}

export function reorderColumns(columns: Column[], columnId: string, afterId: string | null): Column[] {
  const moving = columns.find((column) => column.id === columnId);
  if (!moving) return columns;
  const rest = columns.filter((column) => column.id !== columnId);
  const index = afterId === null ? 0 : rest.findIndex((column) => column.id === afterId) + 1;
  return [...rest.slice(0, index), moving, ...rest.slice(index)];
}
