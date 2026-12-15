import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { BoardDetail } from '../board/board-cache';
import { Dialog } from '../components/Dialog';
import { useI18n } from '../i18n/i18n';
import {
  ACTION_TYPES,
  CONDITION_FIELDS,
  FIELDS,
  TRIGGER_TYPES,
  defaultAction,
  defaultCondition,
  defaultTrigger,
  emptyDraft,
  isDraftComplete,
  type Action,
  type Condition,
  type RuleDraft,
} from './rule-model';

interface Props {
  board: BoardDetail;
  open: boolean;
  initial: RuleDraft | null;
  busy: boolean;
  error: boolean;
  onSave: (draft: RuleDraft) => void;
  onClose: () => void;
}

export function RuleDialog({ board, open, initial, busy, error, onSave, onClose }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<RuleDraft>(initial ?? emptyDraft());
  useEffect(() => {
    if (open) setDraft(initial ?? emptyDraft());
  }, [open, initial]);

  const ids = {
    label: board.labels[0]?.id ?? '',
    column: board.columns[0]?.id ?? '',
    assignee: board.members[0]?.userId ?? '',
  };
  const updateAction = (index: number, next: Action) =>
    setDraft((current) => ({
      ...current,
      actions: current.actions.map((action, at) => (at === index ? next : action)),
    }));
  const updateCondition = (index: number, next: Condition) =>
    setDraft((current) => ({
      ...current,
      conditions: current.conditions.map((condition, at) => (at === index ? next : condition)),
    }));

  const select = (
    label: string,
    value: string,
    options: { value: string; text: string }[],
    onChange: (value: string) => void,
  ) => (
    <select className="select" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.text}
        </option>
      ))}
    </select>
  );
  const columnOptions = board.columns.map((column) => ({ value: column.id, text: column.name }));
  const labelOptions = board.labels.map((label) => ({ value: label.id, text: label.name }));
  const memberOptions = board.members.map((member) => ({ value: member.userId, text: member.name }));
  const priorities = (['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const).map((value) => ({
    value,
    text: t(`priority.${value}`),
  }));

  return (
    <Dialog open={open} title={initial ? t('auto.editRule') : t('auto.newRule')} onClose={onClose}>
      <div className="rule-form">
        <div className="field">
          <label htmlFor="rule-name">{t('auto.name')}</label>
          <input
            id="rule-name"
            className="input"
            value={draft.name}
            maxLength={120}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </div>

        <fieldset className="facet">
          <legend>{t('auto.when')}</legend>
          {select(
            t('auto.when'),
            draft.trigger.type,
            TRIGGER_TYPES.map((type) => ({ value: type, text: t(`auto.trigger.${type}`) })),
            (value) => setDraft({ ...draft, trigger: defaultTrigger(value as (typeof TRIGGER_TYPES)[number]) }),
          )}
          {draft.trigger.type === 'card.moved' &&
            select(
              t('auto.toColumn'),
              draft.trigger.columnId ?? '',
              [{ value: '', text: t('auto.anyColumn') }, ...columnOptions],
              (value) => setDraft({ ...draft, trigger: { type: 'card.moved', ...(value ? { columnId: value } : {}) } }),
            )}
          {draft.trigger.type === 'card.field_changed' &&
            select(
              t('auto.field'),
              draft.trigger.field ?? '',
              [
                { value: '', text: t('auto.anyField') },
                ...FIELDS.map((field) => ({ value: field, text: t(`field.${field}` as 'field.title') })),
              ],
              (value) =>
                setDraft({ ...draft, trigger: { type: 'card.field_changed', ...(value ? { field: value } : {}) } }),
            )}
        </fieldset>

        <fieldset className="facet">
          <legend>{t('auto.if')}</legend>
          {draft.conditions.map((condition, index) => (
            <div key={index} className="rule-row">
              {select(
                t('auto.if'),
                condition.field,
                CONDITION_FIELDS.map((field) => ({ value: field, text: t(`auto.cond.${field}`) })),
                (value) => updateCondition(index, defaultCondition(value as (typeof CONDITION_FIELDS)[number], ids)),
              )}
              {condition.field === 'priority' && (
                <>
                  {select(
                    t('auto.operator'),
                    condition.op,
                    [
                      { value: 'is', text: t('auto.op.is') },
                      { value: 'isNot', text: t('auto.op.isNot') },
                    ],
                    (op) => updateCondition(index, { ...condition, op: op as 'is' | 'isNot' }),
                  )}
                  {select(t('card.priority'), condition.value, priorities, (value) =>
                    updateCondition(index, { ...condition, value }),
                  )}
                </>
              )}
              {condition.field === 'label' && (
                <>
                  {select(
                    t('auto.operator'),
                    condition.op,
                    [
                      { value: 'has', text: t('auto.op.has') },
                      { value: 'hasNot', text: t('auto.op.hasNot') },
                    ],
                    (op) => updateCondition(index, { ...condition, op: op as 'has' | 'hasNot' }),
                  )}
                  {select(t('card.labels'), condition.value, labelOptions, (value) =>
                    updateCondition(index, { ...condition, value }),
                  )}
                </>
              )}
              {condition.field === 'assignee' && (
                <>
                  {select(
                    t('auto.operator'),
                    condition.op,
                    [
                      { value: 'isSet', text: t('auto.op.isSet') },
                      { value: 'isNotSet', text: t('auto.op.isNotSet') },
                      { value: 'is', text: t('auto.op.is') },
                      { value: 'isNot', text: t('auto.op.isNot') },
                    ],
                    (op) =>
                      updateCondition(
                        index,
                        op === 'isSet' || op === 'isNotSet'
                          ? { field: 'assignee', op }
                          : { field: 'assignee', op: op as 'is' | 'isNot', value: ids.assignee },
                      ),
                  )}
                  {'value' in condition &&
                    select(t('card.assignee'), condition.value, memberOptions, (value) =>
                      updateCondition(index, { ...condition, value }),
                    )}
                </>
              )}
              {condition.field === 'column' && (
                <>
                  {select(
                    t('auto.operator'),
                    condition.op,
                    [
                      { value: 'is', text: t('auto.op.is') },
                      { value: 'isNot', text: t('auto.op.isNot') },
                    ],
                    (op) => updateCondition(index, { ...condition, op: op as 'is' | 'isNot' }),
                  )}
                  {select(t('field.columnId'), condition.value, columnOptions, (value) =>
                    updateCondition(index, { ...condition, value }),
                  )}
                </>
              )}
              {condition.field === 'inDoneColumn' &&
                select(
                  t('auto.cond.inDoneColumn'),
                  String(condition.value),
                  [
                    { value: 'true', text: t('auto.inDone') },
                    { value: 'false', text: t('auto.notInDone') },
                  ],
                  (value) => updateCondition(index, { field: 'inDoneColumn', op: 'is', value: value === 'true' }),
                )}
              <button
                type="button"
                className="icon-btn"
                aria-label={t('auto.removeRow')}
                onClick={() => setDraft({ ...draft, conditions: draft.conditions.filter((_, at) => at !== index) })}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn"
            onClick={() => setDraft({ ...draft, conditions: [...draft.conditions, defaultCondition('priority', ids)] })}
          >
            <Plus size={14} aria-hidden="true" />
            <span>{t('auto.addCondition')}</span>
          </button>
        </fieldset>

        <fieldset className="facet">
          <legend>{t('auto.then')}</legend>
          {draft.actions.map((action, index) => (
            <div key={index} className="rule-row">
              {select(
                t('auto.then'),
                action.type,
                ACTION_TYPES.map((type) => ({ value: type, text: t(`auto.action.${type}`) })),
                (value) => updateAction(index, defaultAction(value as Action['type'], ids)),
              )}
              {action.type === 'assign' &&
                select(
                  t('card.assignee'),
                  action.assigneeId ?? '',
                  [{ value: '', text: t('card.unassigned') }, ...memberOptions],
                  (value) => updateAction(index, { type: 'assign', assigneeId: value || null }),
                )}
              {action.type === 'priority' &&
                select(t('card.priority'), action.priority, priorities, (value) =>
                  updateAction(index, { type: 'priority', priority: value }),
                )}
              {(action.type === 'addLabel' || action.type === 'removeLabel') &&
                select(t('card.labels'), action.labelId, labelOptions, (value) =>
                  updateAction(index, { type: action.type, labelId: value }),
                )}
              {action.type === 'move' &&
                select(t('field.columnId'), action.columnId, columnOptions, (value) =>
                  updateAction(index, { type: 'move', columnId: value }),
                )}
              {action.type === 'addChecklistItem' && (
                <input
                  className="input"
                  aria-label={t('checklist.rename')}
                  value={action.text}
                  placeholder={t('checklist.addPlaceholder')}
                  onChange={(event) => updateAction(index, { type: 'addChecklistItem', text: event.target.value })}
                />
              )}
              {action.type === 'comment' && (
                <input
                  className="input"
                  aria-label={t('comments.label')}
                  value={action.body}
                  placeholder={t('comments.placeholder')}
                  onChange={(event) => updateAction(index, { type: 'comment', body: event.target.value })}
                />
              )}
              {action.type === 'email' && (
                <>
                  {select(
                    t('auto.recipient'),
                    action.to,
                    [
                      { value: 'assignee', text: t('card.assignee') },
                      { value: 'owner', text: t('common.owner') },
                    ],
                    (value) => updateAction(index, { ...action, to: value as 'assignee' | 'owner' }),
                  )}
                  <input
                    className="input"
                    aria-label={t('auto.subject')}
                    value={action.subject}
                    placeholder={t('auto.subject')}
                    onChange={(event) => updateAction(index, { ...action, subject: event.target.value })}
                  />
                  <input
                    className="input"
                    aria-label={t('auto.message')}
                    value={action.body}
                    placeholder={t('auto.message')}
                    onChange={(event) => updateAction(index, { ...action, body: event.target.value })}
                  />
                </>
              )}
              <button
                type="button"
                className="icon-btn"
                aria-label={t('auto.removeRow')}
                disabled={draft.actions.length === 1}
                onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, at) => at !== index) })}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn"
            onClick={() => setDraft({ ...draft, actions: [...draft.actions, defaultAction('priority', ids)] })}
          >
            <Plus size={14} aria-hidden="true" />
            <span>{t('auto.addAction')}</span>
          </button>
        </fieldset>

        {error && (
          <div className="form-alert" role="alert">
            {t('auto.saveError')}
          </div>
        )}
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || !isDraftComplete(draft)}
            onClick={() => onSave(draft)}
          >
            {t('board.save')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
