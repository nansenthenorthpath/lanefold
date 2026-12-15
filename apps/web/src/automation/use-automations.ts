import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schemas } from '@lanefold/api-types';
import { api, unwrap, unwrapEmpty } from '../api/client';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';
import type { RuleDraft } from './rule-model';

export type RuleDto = Schemas['RuleDto'];
export type RunDto = Schemas['RunDto'];
type RunPage = Schemas['RunPageDto'];

export const rulesKey = (boardId: string) => ['automations', boardId];

export function useRules(boardId: string) {
  return useQuery({
    queryKey: rulesKey(boardId),
    queryFn: () => unwrap(api.GET('/api/boards/{boardId}/automations', { params: { path: { boardId } } })),
  });
}

export function useSaveRule(boardId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, draft }: { id?: string; draft: RuleDraft }) =>
      id
        ? unwrap(api.PATCH('/api/automations/{id}', { params: { path: { id } }, body: draft as never }))
        : unwrap(
            api.POST('/api/boards/{boardId}/automations', { params: { path: { boardId } }, body: draft as never }),
          ),
    onSuccess: () => client.invalidateQueries({ queryKey: rulesKey(boardId) }),
  });
}

export function useToggleRule(boardId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const { t } = useI18n();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      unwrap(api.PATCH('/api/automations/{id}', { params: { path: { id } }, body: { enabled } })),
    onMutate: async ({ id, enabled }) => {
      await client.cancelQueries({ queryKey: rulesKey(boardId) });
      const before = client.getQueryData<RuleDto[]>(rulesKey(boardId));
      client.setQueryData<RuleDto[]>(rulesKey(boardId), (rules) =>
        rules?.map((rule) => (rule.id === id ? { ...rule, enabled } : rule)),
      );
      return { before };
    },
    onError: (_error, _input, context) => {
      client.setQueryData(rulesKey(boardId), context?.before);
      toast.show(t('error.generic'), 'error');
    },
    onSettled: () => client.invalidateQueries({ queryKey: rulesKey(boardId) }),
  });
}

export function useDeleteRule(boardId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrapEmpty(api.DELETE('/api/automations/{id}', { params: { path: { id } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: rulesKey(boardId) }),
  });
}

export function useRuns(boardId: string, filters: { ruleId: string; status: string }) {
  return useInfiniteQuery<
    RunPage,
    Error,
    { pages: RunPage[]; pageParams: (string | undefined)[] },
    unknown[],
    string | undefined
  >({
    queryKey: ['automation-runs', boardId, filters],
    initialPageParam: undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/boards/{boardId}/automation-runs', {
          params: {
            path: { boardId },
            query: {
              limit: '30',
              ...(filters.ruleId ? { ruleId: filters.ruleId } : {}),
              ...(filters.status ? { status: filters.status as never } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 5000,
  });
}
