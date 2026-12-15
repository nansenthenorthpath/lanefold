import { useMutation, useQuery } from '@tanstack/react-query';
import type { Schemas } from '@lanefold/api-types';
import { api, unwrap } from '../api/client';
import { ApiError, toApiError } from '../api/errors';
import { authStore } from '../auth/auth-store';

export type ImportDto = Schemas['ImportDto'];

const FINISHED = ['COMPLETED', 'FAILED', 'CANCELLED', 'ROLLED_BACK'];
export const isFinished = (status: string) => FINISHED.includes(status);

async function authed(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = authStore.token();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Network error');
  }
  if (!response.ok) {
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    throw toApiError(response.status, body);
  }
  return response;
}

export async function uploadCsv(boardId: string, file: File): Promise<ImportDto> {
  const form = new FormData();
  form.append('file', file);
  return (await authed(`/api/boards/${boardId}/imports`, { method: 'POST', body: form })).json() as Promise<ImportDto>;
}

export async function download(path: string, filename: string): Promise<void> {
  const blob = await (await authed(path)).blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function useImport(id: string | null) {
  return useQuery({
    queryKey: ['import', id],
    enabled: !!id,
    queryFn: () => unwrap(api.GET('/api/imports/{id}', { params: { path: { id: id as string } } })),
    refetchInterval: (query) =>
      query.state.data && !isFinished(query.state.data.status) && query.state.data.status !== 'UPLOADED' ? 700 : false,
  });
}

export function useStartImport(id: string) {
  return useMutation({
    mutationFn: (body: { mapping: Record<string, unknown>; updateExisting: boolean; defaultColumnId?: string }) =>
      unwrap(api.POST('/api/imports/{id}/start', { params: { path: { id } }, body })),
  });
}

export function useCancelImport(id: string) {
  return useMutation({
    mutationFn: (mode: 'keep' | 'rollback') =>
      unwrap(api.POST('/api/imports/{id}/cancel', { params: { path: { id } }, body: { mode } })),
  });
}

export function useImportErrors(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['import-errors', id],
    enabled,
    queryFn: () => unwrap(api.GET('/api/imports/{id}/errors', { params: { path: { id }, query: { limit: '50' } } })),
  });
}
