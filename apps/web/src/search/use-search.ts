import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import type { Schemas } from '@lanefold/api-types';
import { api, unwrap } from '../api/client';
import { apiQuery, type SearchState } from './search-state';

export type SearchResult = Schemas['SearchResultDto'];
export const SEARCH_PAGE = 50;

export function useSearch(boardId: string, state: SearchState, enabled: boolean) {
  const query = apiQuery(state);
  return useInfiniteQuery<
    SearchResult,
    Error,
    { pages: SearchResult[]; pageParams: (string | undefined)[] },
    unknown[],
    string | undefined
  >({
    queryKey: ['search', boardId, query],
    initialPageParam: undefined,
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET('/api/boards/{boardId}/cards/search', {
          params: {
            path: { boardId },
            query: { ...query, limit: String(SEARCH_PAGE), ...(pageParam ? { cursor: pageParam } : {}) } as never,
          },
          signal,
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    staleTime: 10_000,
    placeholderData: keepPreviousData,
  });
}
