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

let session: Session = { token: null, user: null };
const listeners = new Set<() => void>();

function emit(next: Session): void {
  session = next;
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
