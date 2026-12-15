import { chainTooDeep, evaluateAll, matchesTrigger, type CardState } from './automation-logic';
import { actionSchema, conditionSchema, ruleInputSchema, triggerSchema } from './automation-schema';

const A = '4e1fb5ac-6a7f-4a4d-9a9e-0c6c53c5a7f1';
const B = '0b2d3c1a-1111-4222-8333-444455556666';

const card: CardState = {
  priority: 'HIGH',
  assigneeId: A,
  labelIds: [B],
  columnId: A,
  inDoneColumn: false,
  custom: { team: 'Core', points: 5 },
};

describe('trigger matching', () => {
  it('matches only the same kind of event', () => {
    expect(matchesTrigger({ type: 'card.created' }, { type: 'card.created' })).toBe(true);
    expect(matchesTrigger({ type: 'card.created' }, { type: 'card.moved' })).toBe(false);
  });

  it('matches a move to the chosen column or to any column', () => {
    expect(matchesTrigger({ type: 'card.moved', columnId: A }, { type: 'card.moved', columnId: A })).toBe(true);
    expect(matchesTrigger({ type: 'card.moved', columnId: A }, { type: 'card.moved', columnId: B })).toBe(false);
    expect(matchesTrigger({ type: 'card.moved' }, { type: 'card.moved', columnId: B })).toBe(true);
  });

  it('matches a field change to the chosen field or to any field', () => {
    expect(
      matchesTrigger(
        { type: 'card.field_changed', field: 'priority' },
        { type: 'card.field_changed', fields: ['priority', 'title'] },
      ),
    ).toBe(true);
    expect(
      matchesTrigger(
        { type: 'card.field_changed', field: 'deadline' },
        { type: 'card.field_changed', fields: ['priority'] },
      ),
    ).toBe(false);
    expect(matchesTrigger({ type: 'card.field_changed' }, { type: 'card.field_changed', fields: ['title'] })).toBe(
      true,
    );
  });
});

describe('conditions', () => {
  it('checks each kind of field', () => {
    const all = [
      { field: 'priority', op: 'is', value: 'HIGH' },
      { field: 'label', op: 'has', value: B },
      { field: 'assignee', op: 'isSet' },
      { field: 'column', op: 'isNot', value: B },
      { field: 'inDoneColumn', op: 'is', value: false },
      { field: 'custom', key: 'team', op: 'is', value: 'Core' },
    ].map((condition) => conditionSchema.parse(condition));
    expect(evaluateAll(all, card)).toBe(true);
  });

  it('fails when any condition fails and passes with no conditions', () => {
    expect(evaluateAll([conditionSchema.parse({ field: 'priority', op: 'isNot', value: 'HIGH' })], card)).toBe(false);
    expect(evaluateAll([conditionSchema.parse({ field: 'assignee', op: 'isNotSet' })], card)).toBe(false);
    expect(evaluateAll([conditionSchema.parse({ field: 'custom', key: 'points', op: 'is', value: 4 })], card)).toBe(
      false,
    );
    expect(evaluateAll([], card)).toBe(true);
  });
});

describe('schemas', () => {
  it('accepts the two example rules from the specification', () => {
    expect(
      ruleInputSchema.safeParse({
        name: 'Done cleanup',
        trigger: { type: 'card.moved', columnId: A },
        actions: [{ type: 'removeLabel', labelId: B }, { type: 'checkAllChecklist' }],
      }).success,
    ).toBe(true);
    expect(
      ruleInputSchema.safeParse({
        name: 'Overdue',
        trigger: { type: 'deadline.reached' },
        conditions: [{ field: 'inDoneColumn', op: 'is', value: false }],
        actions: [
          { type: 'priority', priority: 'URGENT' },
          { type: 'email', to: 'assignee', subject: 'Overdue', body: 'Please look' },
        ],
      }).success,
    ).toBe(true);
  });

  it('rejects empty actions, unknown types and bad ids', () => {
    expect(ruleInputSchema.safeParse({ name: 'x', trigger: { type: 'card.created' }, actions: [] }).success).toBe(
      false,
    );
    expect(triggerSchema.safeParse({ type: 'something' }).success).toBe(false);
    expect(actionSchema.safeParse({ type: 'addLabel', labelId: 'nope' }).success).toBe(false);
  });
});

describe('chain depth', () => {
  it('stops after five steps', () => {
    expect(chainTooDeep(5, 5)).toBe(false);
    expect(chainTooDeep(6, 5)).toBe(true);
  });
});
