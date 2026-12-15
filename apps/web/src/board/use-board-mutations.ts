import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, unwrap, unwrapEmpty } from '../api/client';
import { ApiError } from '../api/errors';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';
import { refreshCards } from './apply-event';
import {
  adjustCount,
  insertAfter,
  insertByPosition,
  patchCard,
  removeCard,
  reorderColumns,
  type BoardDetail,
  type Card,
  type Column,
  type ColumnCards,
  flatten,
} from './board-cache';

const columnKey = (columnId: string) => ['column-cards', columnId];

export interface MoveInput {
  card: Card;
  toColumnId: string;
  afterId: string | null | undefined;
  silent?: boolean;
  undoing?: boolean;
}

export function useErrorMessage(boardColumns: Column[] = []) {
  const { t } = useI18n();
  return (error: unknown, columnId?: string): string => {
    if (error instanceof ApiError) {
      if (error.status === 0) return t('error.network');
      if (error.code === 'WIP_LIMIT_REACHED') {
        const name = boardColumns.find((column) => column.id === columnId)?.name ?? '';
        return t('toast.wipFull', { column: name });
      }
      if (error.code === 'FORBIDDEN') return t('toast.forbidden');
      if (error.code === 'BLOCKED_BY_OPEN_CARDS') {
        const blockers = (error.details as { blockers?: { title: string }[] } | undefined)?.blockers ?? [];
        return t('toast.blockedByOpen', { cards: blockers.map((card) => `«${card.title}»`).join(', ') });
      }
      if (error.code === 'COLUMN_NOT_EMPTY') return t('toast.columnNotEmpty');
      if (error.code === 'WIP_LIMIT_BELOW_COUNT') return t('toast.limitBelowCount');
    }
    return t('error.generic');
  };
}

export function useMoveCard(boardId: string, columns: Column[], onSettled: () => void) {
  const client = useQueryClient();
  const toast = useToast();
  const { t } = useI18n();
  const message = useErrorMessage(columns);
  const undo: { mutate: (input: MoveInput) => void } = { mutate: (input) => mutation.mutate(input) };

  const mutation = useMutation({
    mutationFn: ({ card, toColumnId, afterId }: MoveInput) =>
      unwrap(
        api.POST('/api/cards/{id}/move', {
          params: { path: { id: card.id } },
          body: { columnId: toColumnId, ...(afterId === undefined ? {} : { afterId }) },
        }),
      ),
    onMutate: async ({ card, toColumnId, afterId }) => {
      const from = card.columnId as string;
      await client.cancelQueries({ queryKey: ['column-cards'] });
      const before = flatten(client.getQueryData<ColumnCards>(columnKey(from)));
      const index = before.findIndex((item) => item.id === card.id);
      const snapshot = {
        previousAfter: index > 0 ? (before[index - 1]?.id ?? null) : null,
        from: client.getQueryData<ColumnCards>(columnKey(from)),
        to: client.getQueryData<ColumnCards>(columnKey(toColumnId)),
        board: client.getQueryData<BoardDetail>(['board', boardId]),
      };
      client.setQueryData<ColumnCards>(columnKey(from), (data) => (data ? removeCard(data, card.id) : data));
      client.setQueryData<ColumnCards>(columnKey(toColumnId), (data) =>
        data ? insertAfter(data, { ...card, columnId: toColumnId }, afterId) : data,
      );
      if (from !== toColumnId) {
        client.setQueryData<BoardDetail>(['board', boardId], (board) =>
          board ? adjustCount(adjustCount(board, from, -1), toColumnId, 1) : board,
        );
      }
      return snapshot;
    },
    onError: (error, { card, toColumnId, undoing }, snapshot) => {
      const from = card.columnId as string;
      if (snapshot) {
        client.setQueryData(columnKey(from), snapshot.from);
        client.setQueryData(columnKey(toColumnId), snapshot.to);
        client.setQueryData(['board', boardId], snapshot.board);
      }
      const reason = message(error, toColumnId);
      toast.show(undoing ? t('toast.undoFailed', { title: card.title, reason }) : reason, 'error');
    },
    onSuccess: (moved, variables, snapshot) => {
      client.setQueryData<ColumnCards>(columnKey(moved.columnId as string), (data) =>
        data ? patchCard(data, moved.id, moved) : data,
      );
      if (!variables.silent && snapshot) {
        const target = columns.find((column) => column.id === moved.columnId)?.name ?? '';
        toast.show(t('toast.moved', { title: moved.title, column: target }), 'info', {
          undo: () => {
            const current = client.getQueryData<ColumnCards>(columnKey(moved.columnId as string));
            if (current && !flatten(current).some((item) => item.id === moved.id)) {
              toast.show(t('toast.undoStale', { title: moved.title }), 'error');
              return;
            }
            undo.mutate({
              card: moved,
              toColumnId: variables.card.columnId as string,
              afterId: snapshot.previousAfter,
              silent: true,
              undoing: true,
            });
          },
        });
      }
      if (moved.blocks > 0) {
        void unwrap(api.GET('/api/cards/{id}/dependencies', { params: { path: { id: moved.id } } }))
          .then((related) =>
            refreshCards(
              client,
              boardId,
              related.blocks.map((item) => item.id),
            ),
          )
          .catch(() => undefined);
      }
    },
    onSettled,
  });
  return mutation;
}

export function useCreateCard(boardId: string, columns: Column[]) {
  const client = useQueryClient();
  const toast = useToast();
  const message = useErrorMessage(columns);
  return useMutation({
    mutationFn: ({ title, columnId }: { title: string; columnId: string }) =>
      unwrap(api.POST('/api/boards/{boardId}/cards', { params: { path: { boardId } }, body: { title, columnId } })),
    onSuccess: (card) => {
      client.setQueryData<ColumnCards>(columnKey(card.columnId as string), (data) =>
        data ? insertByPosition(data, card) : data,
      );
      client.setQueryData<BoardDetail>(['board', boardId], (board) =>
        board ? adjustCount(board, card.columnId as string, 1) : board,
      );
    },
    onError: (error, { columnId }) => toast.show(message(error, columnId), 'error'),
  });
}

export function useReorderColumn(boardId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const message = useErrorMessage();
  return useMutation({
    mutationFn: ({ columnId, afterId }: { columnId: string; afterId: string | null }) =>
      unwrap(api.PATCH('/api/columns/{id}', { params: { path: { id: columnId } }, body: { afterId } })),
    onMutate: async ({ columnId, afterId }) => {
      await client.cancelQueries({ queryKey: ['board', boardId] });
      const board = client.getQueryData<BoardDetail>(['board', boardId]);
      client.setQueryData<BoardDetail>(['board', boardId], (current) =>
        current ? { ...current, columns: reorderColumns(current.columns, columnId, afterId) } : current,
      );
      return { board };
    },
    onError: (error, _input, context) => {
      client.setQueryData(['board', boardId], context?.board);
      toast.show(message(error), 'error');
    },
    onSuccess: (column) => {
      client.setQueryData<BoardDetail>(['board', boardId], (board) =>
        board ? { ...board, columns: board.columns.map((item) => (item.id === column.id ? column : item)) } : board,
      );
    },
  });
}

export function useColumnActions(boardId: string, columns: Column[]) {
  const client = useQueryClient();
  const message = useErrorMessage(columns);
  const toast = useToast();
  const refresh = () => client.invalidateQueries({ queryKey: ['board', boardId] });

  const create = useMutation({
    mutationFn: (body: { name: string; wipLimit?: number | null; isDone?: boolean }) =>
      unwrap(api.POST('/api/boards/{boardId}/columns', { params: { path: { boardId } }, body })),
    onSuccess: refresh,
    onError: (error) => toast.show(message(error), 'error'),
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; wipLimit?: number | null; isDone?: boolean }) =>
      unwrap(api.PATCH('/api/columns/{id}', { params: { path: { id } }, body })),
    onSuccess: refresh,
    onError: (error) => toast.show(message(error), 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => unwrapEmpty(api.DELETE('/api/columns/{id}', { params: { path: { id } } })),
    onSuccess: refresh,
    onError: (error) => toast.show(message(error), 'error'),
  });
  return { create, update, remove };
}
