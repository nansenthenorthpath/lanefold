export type Kind = 'MENTION' | 'ASSIGNED' | 'CARD_CHANGED' | 'SYSTEM';

export const WINDOW_SECONDS = 60;

export function windowStart(now: Date): Date {
  const seconds = Math.floor(now.getTime() / 1000 / WINDOW_SECONDS) * WINDOW_SECONDS;
  return new Date(seconds * 1000);
}

export interface Recipient {
  userId: string;
  kind: Kind;
}

export interface ChangeFacts {
  actorId: string | null;
  assigneeBefore: string | null;
  assigneeAfter: string | null;
  otherFieldsChanged: boolean;
}

export function recipientsForChange(facts: ChangeFacts): Recipient[] {
  const result: Recipient[] = [];
  const assigned = facts.assigneeAfter !== null && facts.assigneeAfter !== facts.assigneeBefore;
  if (assigned && facts.assigneeAfter !== facts.actorId) {
    result.push({ userId: facts.assigneeAfter as string, kind: 'ASSIGNED' });
  }
  if (!assigned && facts.otherFieldsChanged && facts.assigneeAfter !== null && facts.assigneeAfter !== facts.actorId) {
    result.push({ userId: facts.assigneeAfter, kind: 'CARD_CHANGED' });
  }
  return result;
}

export function mentionRecipients(mentioned: string[], actorId: string | null): string[] {
  return mentioned.filter((userId) => userId !== actorId);
}
