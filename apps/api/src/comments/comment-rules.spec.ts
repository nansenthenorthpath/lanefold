import { canDelete, canEdit, editableUntil, extractMentions } from './comment-rules';

const A = '4e1fb5ac-6a7f-4a4d-9a9e-0c6c53c5a7f1';
const B = '0b2d3c1a-1111-4222-8333-444455556666';

describe('extractMentions', () => {
  it('finds each mentioned user once', () => {
    expect(extractMentions(`Hi <@${A}> and <@${B}>, again <@${A}>`)).toEqual([A, B]);
  });

  it('ignores text that only looks like a mention', () => {
    expect(extractMentions('@olena <@not-an-id> <@>')).toEqual([]);
  });
});

describe('edit window', () => {
  const created = new Date('2026-12-15T10:00:00Z');

  it('allows the author up to 15 minutes after posting', () => {
    expect(editableUntil(created).toISOString()).toBe('2026-12-15T10:15:00.000Z');
    expect(canEdit('u1', 'u1', created, new Date('2026-12-15T10:15:00Z'))).toBe(true);
    expect(canEdit('u1', 'u1', created, new Date('2026-12-15T10:15:01Z'))).toBe(false);
  });

  it('never lets someone else, or anyone for a system comment, edit', () => {
    expect(canEdit('u1', 'u2', created, created)).toBe(false);
    expect(canEdit(null, 'u1', created, created)).toBe(false);
  });
});

describe('delete rules', () => {
  it('lets the author delete at any time and the owner delete any comment', () => {
    expect(canDelete('EDITOR', 'u1', 'u1')).toBe(true);
    expect(canDelete('OWNER', 'u1', 'u2')).toBe(true);
    expect(canDelete('OWNER', null, 'u2')).toBe(true);
  });

  it('refuses an editor who is not the author', () => {
    expect(canDelete('EDITOR', 'u1', 'u2')).toBe(false);
    expect(canDelete('EDITOR', null, 'u2')).toBe(false);
  });
});
