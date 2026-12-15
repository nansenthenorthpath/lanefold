import { createStore } from '../ui/hooks';

const pinned = createStore<string[]>('lanefold.pinned', []);
const recent = createStore<string[]>('lanefold.recent', []);

export const usePinned = pinned.use;
export const useRecent = recent.use;

export function togglePin(boardId: string): void {
  const current = pinned.get();
  pinned.set(current.includes(boardId) ? current.filter((id) => id !== boardId) : [boardId, ...current]);
}

export function visitBoard(boardId: string): void {
  const current = recent.get();
  if (current[0] === boardId) return;
  recent.set([boardId, ...current.filter((id) => id !== boardId)].slice(0, 6));
}
