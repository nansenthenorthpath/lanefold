import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { authStore } from '../auth/auth-store';

export interface PresenceUser {
  userId: string;
  name: string;
}

export interface Presence {
  viewers: PresenceUser[];
  editing: Record<string, PresenceUser[]>;
}

export const EMPTY_PRESENCE: Presence = { viewers: [], editing: {} };
export const presenceKey = (boardId: string) => ['presence', boardId] as const;

type Reporter = (cardId: string | null) => void;
let reporter: Reporter | null = null;

export function registerPresenceReporter(next: Reporter | null): void {
  reporter = next;
}

function usePresenceSelect<T>(boardId: string, select: (presence: Presence) => T): T | undefined {
  const query = useQuery({
    queryKey: presenceKey(boardId),
    queryFn: () => EMPTY_PRESENCE,
    initialData: EMPTY_PRESENCE,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    select,
  });
  return query.data;
}

export function useOtherViewers(boardId: string): PresenceUser[] {
  const me = authStore.snapshot().user?.id;
  return usePresenceSelect(boardId, (presence) => presence.viewers.filter((viewer) => viewer.userId !== me)) ?? [];
}

export function useCardEditors(boardId: string, cardId: string): PresenceUser[] {
  const me = authStore.snapshot().user?.id;
  return (
    usePresenceSelect(boardId, (presence) => (presence.editing[cardId] ?? []).filter((user) => user.userId !== me)) ??
    []
  );
}

export function useReportEditing(boardId: string, cardId: string, active: boolean): void {
  const client = useQueryClient();
  useEffect(() => {
    if (!active) return;
    reporter?.(cardId);
    return () => {
      reporter?.(null);
    };
  }, [active, boardId, cardId, client]);
}
