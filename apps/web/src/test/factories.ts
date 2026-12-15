import type { Card } from '../board/board-cache';

export function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: 'card',
    boardId: 'board',
    columnId: 'column',
    title: 'Title',
    description: '',
    position: 'a1',
    assigneeId: null,
    priority: 'MEDIUM',
    deadline: null,
    labelIds: [],
    custom: {},
    version: 1,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    checklistTotal: 0,
    checklistDone: 0,
    openBlockers: 0,
    blocks: 0,
    ...overrides,
  };
}
