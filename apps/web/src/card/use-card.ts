import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { Schemas } from '@lanefold/api-types';
import { api, unwrap } from '../api/client';
import { ApiError } from '../api/errors';
import type { Card } from '../board/board-cache';

export type ActivityItem = Schemas['ActivityItemDto'];
type ActivityPage = Schemas['ActivityPageDto'];

export function useCard(cardId: string) {
  return useQuery<Card, Error>({
    queryKey: ['card', cardId],
    queryFn: () => unwrap(api.GET('/api/cards/{id}', { params: { path: { id: cardId } } })),
    staleTime: 30_000,
    retry: (count, error) => !(error instanceof ApiError && [403, 404].includes(error.status)) && count < 2,
  });
}

export function useCardActivity(cardId: string, enabled: boolean) {
  return useInfiniteQuery<
    ActivityPage,
    Error,
    { pages: ActivityPage[]; pageParams: (string | undefined)[] },
    string[],
    string | undefined
  >({
    queryKey: ['card-activity', cardId],
    initialPageParam: undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/cards/{id}/activity', {
          params: { path: { id: cardId }, query: { limit: 30, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    staleTime: 10_000,
  });
}
