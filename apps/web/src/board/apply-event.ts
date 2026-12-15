import { api, unwrap } from '../api/client';
import type { QueryClient } from '@tanstack/react-query';
import {
  adjustCount,
  insertByPosition,
  patchCard,
  removeCard,
  type BoardDetail,
  type Card,
  type Column,
  type ColumnCards,
} from './board-cache';

export interface BoardEvent {
  type: string;
  boardId: string;
  data: Record<string, unknown>;
}

interface Hooks {
  userId: string;
  onRevoked: () => void;
}

const columnKey = (columnId: string) => ['column-cards', columnId];

function updateColumn(client: QueryClient, columnId: string | null, change: (data: ColumnCards) => ColumnCards): void {
  if (!columnId) return;
  client.setQueryData<ColumnCards>(columnKey(columnId), (data) => (data ? change(data) : data));
}

function updateBoard(client: QueryClient, boardId: string, change: (board: BoardDetail) => BoardDetail): void {
  client.setQueryData<BoardDetail>(['board', boardId], (board) => (board ? change(board) : board));
}

export function refreshCards(client: QueryClient, boardId: string, ids: string[]): void {
  for (const id of ids.slice(0, 50)) {
    void client.invalidateQueries({ queryKey: ['card-deps', id] });
    void unwrap(api.GET('/api/cards/{id}', { params: { path: { id } } }))
      .then((card) => {
        client.setQueryData(['card', id], card);
        updateColumn(client, card.columnId, (cached) => patchCard(cached, id, card));
      })
      .catch(() => undefined);
  }
  void client.invalidateQueries({ queryKey: ['search', boardId] });
}

const byPosition = (a: Column, b: Column) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0);

export function applyBoardEvent(client: QueryClient, event: BoardEvent, hooks: Hooks): void {
  const { boardId, data } = event;
  switch (event.type) {
    case 'card.created': {
      const card = data.card as Card;
      updateColumn(client, card.columnId, (cached) => insertByPosition(cached, card));
      if (card.columnId) updateBoard(client, boardId, (board) => adjustCount(board, card.columnId as string, 1));
      break;
    }
    case 'card.updated': {
      const card = data.card as Card;
      updateColumn(client, card.columnId, (cached) => patchCard(cached, card.id, card));
      client.setQueryData(['card', card.id], card);
      void client.invalidateQueries({ queryKey: ['card-activity', card.id] });
      break;
    }
    case 'card.moved': {
      const card = data.card as Card;
      const from = data.fromColumnId as string | null;
      updateColumn(client, from, (cached) => removeCard(cached, card.id));
      updateColumn(client, card.columnId, (cached) => insertByPosition(removeCard(cached, card.id), card));
      client.setQueryData(['card', card.id], card);
      void client.invalidateQueries({ queryKey: ['card-activity', card.id] });
      if (from !== card.columnId) {
        updateBoard(client, boardId, (board) => {
          const without = from ? adjustCount(board, from, -1) : board;
          return card.columnId ? adjustCount(without, card.columnId, 1) : without;
        });
      }
      break;
    }
    case 'card.deleted': {
      const columnId = data.columnId as string | null;
      updateColumn(client, columnId, (cached) => removeCard(cached, data.cardId as string));
      void client.invalidateQueries({ queryKey: ['card', data.cardId as string] });
      if (columnId) updateBoard(client, boardId, (board) => adjustCount(board, columnId, -1));
      break;
    }
    case 'column.created':
    case 'column.updated': {
      const column = data.column as Column;
      updateBoard(client, boardId, (board) => ({
        ...board,
        columns: [...board.columns.filter((item) => item.id !== column.id), column].sort(byPosition),
      }));
      break;
    }
    case 'column.deleted':
      updateBoard(client, boardId, (board) => ({
        ...board,
        columns: board.columns.filter((item) => item.id !== data.columnId),
      }));
      client.removeQueries({ queryKey: columnKey(data.columnId as string) });
      break;
    case 'board.updated':
      updateBoard(client, boardId, (board) => ({ ...board, name: data.name as string }));
      break;
    case 'member.added':
    case 'member.updated': {
      const member = data.member as BoardDetail['members'][number];
      updateBoard(client, boardId, (board) => ({
        ...board,
        members: [...board.members.filter((item) => item.userId !== member.userId), member],
      }));
      break;
    }
    case 'member.removed':
      if (data.userId === hooks.userId) hooks.onRevoked();
      else
        updateBoard(client, boardId, (board) => ({
          ...board,
          members: board.members.filter((item) => item.userId !== data.userId),
        }));
      break;
    case 'board.deleted':
      hooks.onRevoked();
      break;
    case 'card.archived': {
      const columnId = data.columnId as string | null;
      const card = data.card as Card;
      updateColumn(client, columnId, (cached) => removeCard(cached, data.cardId as string));
      if (columnId) updateBoard(client, boardId, (board) => adjustCount(board, columnId, -1));
      client.setQueryData(['card', card.id], card);
      void client.invalidateQueries({ queryKey: ['search', boardId] });
      void client.invalidateQueries({ queryKey: ['card-activity', card.id] });
      break;
    }
    case 'card.restored': {
      const card = data.card as Card;
      updateColumn(client, card.columnId, (cached) => insertByPosition(cached, card));
      if (card.columnId) updateBoard(client, boardId, (board) => adjustCount(board, card.columnId as string, 1));
      client.setQueryData(['card', card.id], card);
      void client.invalidateQueries({ queryKey: ['search', boardId] });
      void client.invalidateQueries({ queryKey: ['card-activity', card.id] });
      break;
    }
    case 'comment.created':
    case 'comment.updated':
    case 'comment.deleted':
      void client.invalidateQueries({ queryKey: ['comments', data.cardId as string] });
      break;
    case 'checklist.changed': {
      const card = data.card as Card | null;
      if (card) {
        updateColumn(client, card.columnId, (cached) => patchCard(cached, card.id, card));
        client.setQueryData(['card', card.id], card);
      }
      void client.invalidateQueries({ queryKey: ['checklist', data.cardId as string] });
      void client.invalidateQueries({ queryKey: ['card-activity', data.cardId as string] });
      void client.invalidateQueries({ queryKey: ['search', boardId] });
      break;
    }
    case 'dependencies.changed':
      refreshCards(client, boardId, data.cardIds as string[]);
      break;
    case 'customField.created':
    case 'customField.deleted':
      void client.invalidateQueries({ queryKey: ['board', boardId] });
      void client.invalidateQueries({ queryKey: ['column-cards'] });
      break;
    default:
      break;
  }
  if (event.type.startsWith('card.')) void client.invalidateQueries({ queryKey: ['search', boardId] });
}
