import type { BoardDetail, Card } from '../board/board-cache';
import { conflictingFields, diffToPatch, fromLocalInput, isEmptyPatch, toFormValues, toLocalInput } from './card-form';

const board: BoardDetail = {
  id: 'b',
  name: 'B',
  role: 'OWNER',
  columns: [],
  members: [],
  labels: [],
  customFields: [
    { id: 'f1', key: 'points', name: 'Points', type: 'NUMBER', options: null },
    { id: 'f2', key: 'team', name: 'Team', type: 'SELECT', options: ['A', 'B'] },
  ],
};

const card: Card = {
  id: 'c',
  boardId: 'b',
  columnId: 'col',
  title: 'Title',
  description: 'Body',
  position: 'a1',
  assigneeId: 'u1',
  priority: 'MEDIUM',
  deadline: '2026-12-31T10:00:00.000Z',
  labelIds: ['l2', 'l1'],
  custom: { points: 5 },
  version: 3,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  openBlockers: 0,
  blocks: 0,
};

describe('card form', () => {
  it('turns a card into form text and back into nothing changed', () => {
    const values = toFormValues(card, board);
    expect(values.custom).toEqual({ points: '5', team: '' });
    expect(values.labelIds).toEqual(['l1', 'l2']);
    expect(isEmptyPatch(diffToPatch(card, values, board))).toBe(true);
  });

  it('sends only what changed, with typed custom values and nulls for cleared ones', () => {
    const values = toFormValues(card, board);
    const patch = diffToPatch(
      card,
      {
        ...values,
        title: '  New title ',
        priority: 'HIGH',
        assigneeId: '',
        labelIds: ['l1'],
        custom: { points: '', team: 'B' },
      },
      board,
    );
    expect(patch).toEqual({
      title: 'New title',
      priority: 'HIGH',
      assigneeId: null,
      labelIds: ['l1'],
      custom: { points: null, team: 'B' },
    });
    expect(diffToPatch(card, { ...values, custom: { points: '8', team: '' } }, board).custom).toEqual({ points: 8 });
  });

  it('detects a changed or cleared deadline but not a re-typed equal one', () => {
    const values = toFormValues(card, board);
    expect(diffToPatch(card, { ...values, deadline: '' }, board)).toEqual({ deadline: null });
    expect(isEmptyPatch(diffToPatch(card, { ...values, deadline: toLocalInput(card.deadline) }, board))).toBe(true);
    expect(diffToPatch(card, { ...values, deadline: '2027-01-02T09:30' }, board).deadline).toBe(
      fromLocalInput('2027-01-02T09:30'),
    );
  });

  it('lists only the fields that both sides changed as conflicts', () => {
    const theirs: Card = { ...card, title: 'Theirs', priority: 'URGENT', version: 4, custom: { points: 9 } };
    const patch = { title: 'Mine', description: 'My body', custom: { points: 1 } };
    expect(conflictingFields(patch, card, theirs)).toEqual(['title', 'custom.points']);
  });
});
