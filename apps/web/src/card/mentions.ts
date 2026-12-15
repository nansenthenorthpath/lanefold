export interface Member {
  userId: string;
  name: string;
}

export type Segment = { type: 'text'; value: string } | { type: 'mention'; userId: string };

const TOKEN = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/g;

export function splitBody(body: string): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;
  for (const match of body.matchAll(TOKEN)) {
    if (match.index > cursor) segments.push({ type: 'text', value: body.slice(cursor, match.index) });
    segments.push({ type: 'mention', userId: match[1] as string });
    cursor = match.index + match[0].length;
  }
  if (cursor < body.length) segments.push({ type: 'text', value: body.slice(cursor) });
  return segments;
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function toWire(text: string, picked: Member[]): string {
  let result = text;
  for (const member of [...picked].sort((a, b) => b.name.length - a.name.length)) {
    result = result.replace(new RegExp(`@${escape(member.name)}(?![\\p{L}\\p{N}])`, 'gu'), `<@${member.userId}>`);
  }
  return result;
}

export function fromWire(body: string, members: Member[]): { text: string; picked: Member[] } {
  const picked = new Map<string, Member>();
  const text = splitBody(body)
    .map((segment) => {
      if (segment.type === 'text') return segment.value;
      const member = members.find((entry) => entry.userId === segment.userId);
      if (!member) return '@?';
      picked.set(member.userId, member);
      return `@${member.name}`;
    })
    .join('');
  return { text, picked: [...picked.values()] };
}

export function activeMention(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^\s@<>]{0,30})$/u.exec(before);
  if (!match) return null;
  return { start: before.length - match[2]!.length - 1, query: match[2] ?? '' };
}

export function filterMembers(members: Member[], query: string, limit = 6): Member[] {
  const needle = query.toLowerCase();
  const starts = (name: string) =>
    name
      .toLowerCase()
      .split(/\s+/)
      .some((word) => word.startsWith(needle));
  return members.filter((member) => needle === '' || starts(member.name)).slice(0, limit);
}

export function insertMention(
  text: string,
  start: number,
  caret: number,
  member: Member,
): { text: string; caret: number } {
  const inserted = `@${member.name} `;
  return { text: text.slice(0, start) + inserted + text.slice(caret), caret: start + inserted.length };
}
