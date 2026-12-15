import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schemas } from '@lanefold/api-types';
import { api, unwrap } from '../api/client';

export type BulkJob = Schemas['BulkJobDto'];

export type BulkActionInput =
  | { type: 'assign'; assigneeId: string | null }
  | { type: 'priority'; priority: string }
  | { type: 'labels'; add: string[]; remove: string[] }
  | { type: 'move'; columnId: string }
  | { type: 'archive' }
  | { type: 'restore' };

export type BulkSelection = { ids: string[] } | { filter: Record<string, string> };

export function useBulkJob(jobId: string | null) {
  return useQuery({
    queryKey: ['bulk-job', jobId],
    enabled: !!jobId,
    queryFn: () => unwrap(api.GET('/api/bulk-jobs/{id}', { params: { path: { id: jobId as string } } })),
    refetchInterval: (query) =>
      query.state.data && ['COMPLETED', 'FAILED'].includes(query.state.data.status) ? false : 1000,
  });
}

export function useRunBulk(boardId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { selection: BulkSelection; action: BulkActionInput }) =>
      unwrap(api.POST('/api/boards/{boardId}/bulk', { params: { path: { boardId } }, body: input as never })),
    onSuccess: (job) => {
      client.setQueryData(['bulk-job', job.id], job);
    },
  });
}

export function refreshAfterBulk(client: ReturnType<typeof useQueryClient>, boardId: string): void {
  void client.invalidateQueries({ queryKey: ['search', boardId] });
  void client.invalidateQueries({ queryKey: ['column-cards'] });
  void client.invalidateQueries({ queryKey: ['board', boardId] });
}
