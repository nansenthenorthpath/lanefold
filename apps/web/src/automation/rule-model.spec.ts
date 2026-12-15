import { defaultAction, defaultCondition, emptyDraft, isDraftComplete } from './rule-model';

const ids = { label: 'l1', column: 'c1', assignee: 'u1' };

describe('rule draft', () => {
  it('starts as a valid shape but needs a name', () => {
    const draft = emptyDraft();
    expect(isDraftComplete(draft)).toBe(false);
    expect(isDraftComplete({ ...draft, name: 'Escalate' })).toBe(true);
  });

  it('asks for the text an action needs', () => {
    const base = { ...emptyDraft(), name: 'x' };
    expect(isDraftComplete({ ...base, actions: [defaultAction('comment', ids)] })).toBe(false);
    expect(isDraftComplete({ ...base, actions: [{ type: 'comment', body: 'Hi' }] })).toBe(true);
    expect(isDraftComplete({ ...base, actions: [defaultAction('email', ids)] })).toBe(false);
    expect(isDraftComplete({ ...base, actions: [defaultAction('checkAllChecklist', ids)] })).toBe(true);
    expect(isDraftComplete({ ...base, actions: [] })).toBe(false);
  });

  it('builds defaults that the server accepts as to shape', () => {
    expect(defaultCondition('inDoneColumn', ids)).toEqual({ field: 'inDoneColumn', op: 'is', value: false });
    expect(defaultAction('removeLabel', ids)).toEqual({ type: 'removeLabel', labelId: 'l1' });
    expect(defaultAction('assign', ids)).toEqual({ type: 'assign', assigneeId: 'u1' });
  });
});
