import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { Schemas } from '@lanefold/api-types';
import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { api, clientId, unwrap } from '../api/client';
import { authStore, useSession } from '../auth/auth-store';

export type NotificationItem = Schemas['NotificationDto'];
type Page = Schemas['NotificationPageDto'];

export const unreadKey = ['notifications', 'unread'];
export const listKey = ['notifications', 'list'];

export function useUnreadCount() {
  const { token } = useSession();
  return useQuery({
    queryKey: unreadKey,
    enabled: !!token,
    queryFn: async () => (await unwrap(api.GET('/api/notifications/unread-count'))).count,
    staleTime: 60_000,
  });
}

export function useNotificationList(enabled: boolean) {
  return useInfiniteQuery<Page, Error, InfiniteData<Page, string | undefined>, string[], string | undefined>({
    queryKey: listKey,
    enabled,
    initialPageParam: undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/notifications', {
          params: { query: { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 10_000,
  });
}

export function useMarkRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/api/notifications/{id}/read', { params: { path: { id } } })),
    onMutate: (id) => {
      client.setQueryData<InfiniteData<Page, string | undefined>>(listKey, (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                items: page.items.map((item) => (item.id === id ? { ...item, read: true } : item)),
              })),
            }
          : data,
      );
    },
    onSuccess: (result) => client.setQueryData(unreadKey, result.count),
  });
}

export function useMarkAllRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST('/api/notifications/read-all')),
    onSuccess: () => {
      client.setQueryData(unreadKey, 0);
      client.setQueryData<InfiniteData<Page, string | undefined>>(listKey, (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                items: page.items.map((item) => ({ ...item, read: true })),
              })),
            }
          : data,
      );
    },
  });
}

export function useNotificationSocket() {
  const client = useQueryClient();
  const { token } = useSession();

  useEffect(() => {
    if (!token) return;
    const socket = io({
      auth: { token: authStore.token(), clientId: `${clientId}:inbox` },
      transports: ['websocket'],
      reconnectionDelayMax: 5000,
    });
    socket.on(
      'user:event',
      (event: { type: string; data: { unreadCount: number; notification: NotificationItem | null } }) => {
        if (event.type !== 'notification.changed') return;
        client.setQueryData(unreadKey, event.data.unreadCount);
        void client.invalidateQueries({ queryKey: listKey });
      },
    );
    socket.on('connect', () => void client.invalidateQueries({ queryKey: unreadKey }));
    return () => {
      socket.close();
    };
  }, [token, client]);
}
