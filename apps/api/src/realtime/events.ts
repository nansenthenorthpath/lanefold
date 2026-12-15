export interface BoardEvent {
  type: string;
  boardId: string;
  userId?: string;
  data: Record<string, unknown>;
}

export interface EventSink {
  emit(event: BoardEvent): void;
  defer(task: () => Promise<void>): void;
}

export interface PublishedEvent extends BoardEvent {
  originClientId: string | null;
  at: string;
}

export const EVENTS_CHANNEL = 'lanefold:events';
