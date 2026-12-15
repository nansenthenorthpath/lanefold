export type Trigger =
  | { type: 'card.created' }
  | { type: 'card.moved'; columnId?: string }
  | { type: 'card.field_changed'; field?: string }
  | { type: 'deadline.reached' };

export type Condition =
  | { field: 'priority'; op: 'is' | 'isNot'; value: string }
  | { field: 'label'; op: 'has' | 'hasNot'; value: string }
  | { field: 'assignee'; op: 'is' | 'isNot'; value: string }
  | { field: 'assignee'; op: 'isSet' | 'isNotSet' }
  | { field: 'column'; op: 'is' | 'isNot'; value: string }
  | { field: 'inDoneColumn'; op: 'is'; value: boolean };

export type Action =
  | { type: 'assign'; assigneeId: string | null }
  | { type: 'priority'; priority: string }
  | { type: 'addLabel'; labelId: string }
  | { type: 'removeLabel'; labelId: string }
  | { type: 'move'; columnId: string }
  | { type: 'addChecklistItem'; text: string }
  | { type: 'checkAllChecklist' }
  | { type: 'comment'; body: string }
  | { type: 'email'; to: 'assignee' | 'owner'; subject: string; body: string };

export interface RuleDraft {
  name: string;
  enabled: boolean;
  trigger: Trigger;
  conditions: Condition[];
  actions: Action[];
}

export const TRIGGER_TYPES = ['card.created', 'card.moved', 'card.field_changed', 'deadline.reached'] as const;
export const FIELDS = ['title', 'description', 'priority', 'assigneeId', 'deadline', 'labelIds', 'custom'] as const;
export const ACTION_TYPES = [
  'assign',
  'priority',
  'addLabel',
  'removeLabel',
  'move',
  'addChecklistItem',
  'checkAllChecklist',
  'comment',
  'email',
] as const;
export const CONDITION_FIELDS = ['priority', 'label', 'assignee', 'column', 'inDoneColumn'] as const;

export function emptyDraft(): RuleDraft {
  return {
    name: '',
    enabled: true,
    trigger: { type: 'card.created' },
    conditions: [],
    actions: [{ type: 'priority', priority: 'HIGH' }],
  };
}

export function defaultTrigger(type: Trigger['type']): Trigger {
  return type === 'card.moved' ? { type } : type === 'card.field_changed' ? { type } : { type };
}

export function defaultCondition(
  field: (typeof CONDITION_FIELDS)[number],
  ids: { label: string; column: string; assignee: string },
): Condition {
  switch (field) {
    case 'priority':
      return { field, op: 'is', value: 'URGENT' };
    case 'label':
      return { field, op: 'has', value: ids.label };
    case 'assignee':
      return { field, op: 'isSet' };
    case 'column':
      return { field, op: 'is', value: ids.column };
    case 'inDoneColumn':
      return { field, op: 'is', value: false };
  }
}

export function defaultAction(type: Action['type'], ids: { label: string; column: string; assignee: string }): Action {
  switch (type) {
    case 'assign':
      return { type, assigneeId: ids.assignee || null };
    case 'priority':
      return { type, priority: 'URGENT' };
    case 'addLabel':
    case 'removeLabel':
      return { type, labelId: ids.label };
    case 'move':
      return { type, columnId: ids.column };
    case 'addChecklistItem':
      return { type, text: '' };
    case 'checkAllChecklist':
      return { type };
    case 'comment':
      return { type, body: '' };
    case 'email':
      return { type, to: 'assignee', subject: '', body: '' };
  }
}

export function isDraftComplete(draft: RuleDraft): boolean {
  if (draft.name.trim() === '' || draft.actions.length === 0) return false;
  return draft.actions.every((action) => {
    switch (action.type) {
      case 'addChecklistItem':
        return action.text.trim() !== '';
      case 'comment':
        return action.body.trim() !== '';
      case 'email':
        return action.subject.trim() !== '' && action.body.trim() !== '';
      case 'addLabel':
      case 'removeLabel':
        return action.labelId !== '';
      case 'move':
        return action.columnId !== '';
      default:
        return true;
    }
  });
}
