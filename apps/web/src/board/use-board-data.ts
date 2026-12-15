import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../api/client';
import { ApiError } from '../api/errors';
import type { BoardDetail, CardPage } from './board-cache';

export const PAGE_SIZE = 100;

export function useBoardDetail(boardId: string) {
  return useQuery<BoardDetail, Error>({
    queryKey: ['board', boardId],
    queryFn: () => unwrap(api.GET('/api/boards/{boardId}', { params: { path: { boardId } } })),
    staleTime: 60_000,
    retry: (count, error) => !(error instanceof ApiError && [403, 404].includes(error.status)) && count < 2,
  });
}

export function useColumnCards(columnId: string) {
  return useInfiniteQuery<
    CardPage,
    Error,
    { pages: CardPage[]; pageParams: (string | undefined)[] },
    string[],
    string | undefined
  >({
    queryKey: ['column-cards', columnId],
    initialPageParam: undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/columns/{id}/cards', {
          params: {
            path: { id: columnId },
            query: { limit: String(PAGE_SIZE), ...(pageParam ? { cursor: pageParam } : {}) },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: Infinity,
  });
}
