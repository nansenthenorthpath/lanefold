import type { Condition, Trigger } from './automation-schema';

export interface TriggerEvent {
  type: Trigger['type'];
  columnId?: string | null;
  fields?: string[];
}

export function matchesTrigger(trigger: Trigger, event: TriggerEvent): boolean {
  if (trigger.type !== event.type) return false;
  if (trigger.type === 'card.moved') return trigger.columnId === undefined || trigger.columnId === event.columnId;
  if (trigger.type === 'card.field_changed')
    return trigger.field === undefined || (event.fields ?? []).includes(trigger.field);
  return true;
}

export interface CardState {
  priority: string;
  assigneeId: string | null;
  labelIds: string[];
  columnId: string | null;
  inDoneColumn: boolean;
  custom: Record<string, unknown>;
}

export function evaluateCondition(condition: Condition, card: CardState): boolean {
  switch (condition.field) {
    case 'priority':
      return (card.priority === condition.value) === (condition.op === 'is');
    case 'label':
      return card.labelIds.includes(condition.value) === (condition.op === 'has');
    case 'assignee':
      if (!('value' in condition)) return (card.assigneeId !== null) === (condition.op === 'isSet');
      return (card.assigneeId === condition.value) === (condition.op === 'is');
    case 'column':
      return (card.columnId === condition.value) === (condition.op === 'is');
    case 'inDoneColumn':
      return card.inDoneColumn === condition.value;
    case 'custom':
      return (card.custom[condition.key] === condition.value) === (condition.op === 'is');
  }
}

export function evaluateAll(conditions: Condition[], card: CardState): boolean {
  return conditions.every((condition) => evaluateCondition(condition, card));
}

export function chainTooDeep(depth: number, max: number): boolean {
  return depth > max;
}
