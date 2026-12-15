import { useSyncExternalStore } from 'react';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

interface Session {
  token: string | null;
  user: SessionUser | null;
}

const KEY = 'lanefold.session';

function restore(): Session {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Session;
      if (parsed.token && parsed.user) return parsed;
    }
  } catch {
    window.sessionStorage.removeItem(KEY);
  }
  return { token: null, user: null };
}

let session: Session = restore();
const listeners = new Set<() => void>();

function emit(next: Session): void {
  session = next;
  if (next.token) window.sessionStorage.setItem(KEY, JSON.stringify(next));
  else window.sessionStorage.removeItem(KEY);
  listeners.forEach((listener) => listener());
}

export const authStore = {
  token: () => session.token,
  signIn: (token: string, user: SessionUser) => emit({ token, user }),
  signOut: () => emit({ token: null, user: null }),
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  snapshot: () => session,
};

export function useSession(): Session {
  return useSyncExternalStore(authStore.subscribe, authStore.snapshot);
}
