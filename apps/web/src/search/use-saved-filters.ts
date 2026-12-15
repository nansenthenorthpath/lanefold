import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap, unwrapEmpty } from '../api/client';
import { ApiError } from '../api/errors';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';
import { apiQuery, parseState, type SearchState } from './search-state';
import type { Schemas } from '@lanefold/api-types';

export type SavedFilter = Schemas['SavedFilterDto'];

const key = (boardId: string) => ['saved-filters', boardId];

export function queryOf(state: SearchState): Record<string, string> {
  return apiQuery(state);
}

export function applySaved(current: SearchState, filter: SavedFilter): SearchState {
  return { ...parseState(new URLSearchParams(filter.query)), view: current.view };
}

export function sameQuery(a: Record<string, string>, b: Record<string, string>): boolean {
  const left = Object.entries(a).sort(([x], [y]) => x.localeCompare(y));
  const right = Object.entries(b).sort(([x], [y]) => x.localeCompare(y));
  return (
    left.length === right.length &&
    left.every(([name, value], index) => right[index]?.[0] === name && right[index]?.[1] === value)
  );
}

export function useSavedFilters(boardId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const { t } = useI18n();
  const refresh = () => client.invalidateQueries({ queryKey: key(boardId) });
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'SAVED_FILTER_NAME_TAKEN')
      toast.show(t('saved.nameTaken'), 'error');
    else if (error instanceof ApiError && error.code === 'SAVED_FILTER_LIMIT') toast.show(t('saved.limit'), 'error');
    else toast.show(t('error.generic'), 'error');
  };

  const list = useQuery({
    queryKey: key(boardId),
    queryFn: () => unwrap(api.GET('/api/boards/{boardId}/saved-filters', { params: { path: { boardId } } })),
  });
  const create = useMutation({
    mutationFn: (input: { name: string; query: Record<string, string> }) =>
      unwrap(api.POST('/api/boards/{boardId}/saved-filters', { params: { path: { boardId } }, body: input })),
    onSuccess: refresh,
    onError,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; query?: Record<string, string> }) =>
      unwrap(api.PATCH('/api/saved-filters/{id}', { params: { path: { id } }, body })),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => unwrapEmpty(api.DELETE('/api/saved-filters/{id}', { params: { path: { id } } })),
    onSuccess: refresh,
    onError,
  });
  return { list, create, update, remove };
}
