import { mentionRecipients, recipientsForChange, windowStart } from './notification-rules';

describe('windowStart', () => {
  it('puts changes of the same minute in one window and the next minute in another', () => {
    const a = windowStart(new Date('2026-12-15T10:00:01Z'));
    const b = windowStart(new Date('2026-12-15T10:00:59.999Z'));
    const c = windowStart(new Date('2026-12-15T10:01:00Z'));
    expect(a.getTime()).toBe(b.getTime());
    expect(c.getTime() - a.getTime()).toBe(60_000);
  });
});

describe('recipientsForChange', () => {
  const base = { actorId: 'actor', assigneeBefore: null, assigneeAfter: null, otherFieldsChanged: false };

  it('notifies a new assignee with an assignment, not with a change', () => {
    expect(recipientsForChange({ ...base, assigneeAfter: 'u1', otherFieldsChanged: true })).toEqual([
      { userId: 'u1', kind: 'ASSIGNED' },
    ]);
  });

  it('notifies the assignee about other changes made by someone else', () => {
    expect(
      recipientsForChange({ ...base, assigneeBefore: 'u1', assigneeAfter: 'u1', otherFieldsChanged: true }),
    ).toEqual([{ userId: 'u1', kind: 'CARD_CHANGED' }]);
  });

  it('never notifies the person who made the change', () => {
    expect(recipientsForChange({ ...base, assigneeAfter: 'actor' })).toEqual([]);
    expect(
      recipientsForChange({ ...base, assigneeBefore: 'actor', assigneeAfter: 'actor', otherFieldsChanged: true }),
    ).toEqual([]);
  });

  it('says nothing when nothing relevant changed or the card has no assignee', () => {
    expect(recipientsForChange({ ...base, assigneeBefore: 'u1', assigneeAfter: 'u1' })).toEqual([]);
    expect(recipientsForChange({ ...base, otherFieldsChanged: true })).toEqual([]);
  });

  it('does not notify the previous assignee that they were unassigned', () => {
    expect(recipientsForChange({ ...base, assigneeBefore: 'u1', assigneeAfter: null })).toEqual([]);
  });
});

describe('mentionRecipients', () => {
  it('skips the author', () => {
    expect(mentionRecipients(['a', 'b'], 'a')).toEqual(['b']);
    expect(mentionRecipients(['a'], null)).toEqual(['a']);
  });
});
