import { COMMENT_EDIT_WINDOW_MINUTES } from '@lanefold/shared';

const MENTION = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/g;

export function extractMentions(body: string): string[] {
  return [...new Set([...body.matchAll(MENTION)].map((match) => match[1] as string))];
}

export function editableUntil(createdAt: Date): Date {
  return new Date(createdAt.getTime() + COMMENT_EDIT_WINDOW_MINUTES * 60_000);
}

export function canEdit(authorId: string | null, actorId: string, createdAt: Date, now: Date): boolean {
  return authorId !== null && authorId === actorId && now.getTime() <= editableUntil(createdAt).getTime();
}

export function canDelete(role: 'OWNER' | 'EDITOR' | 'VIEWER', authorId: string | null, actorId: string): boolean {
  return role === 'OWNER' || (authorId !== null && authorId === actorId);
}
