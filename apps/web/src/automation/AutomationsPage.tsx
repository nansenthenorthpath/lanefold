import { ArrowLeft, Pencil, Plus, Trash2, Zap } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../api/errors';
import { useBoardDetail } from '../board/use-board-data';
import type { BoardDetail } from '../board/board-cache';
import { Skeleton } from '../components/Skeleton';
import { ErrorState, State } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';
import { usePageTitle } from '../ui/hooks';
import { ForbiddenPage } from '../pages/ForbiddenPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { RuleDialog } from './RuleDialog';
import type { Action, Condition, RuleDraft, Trigger } from './rule-model';
import {
  useDeleteRule,
  useRules,
  useRuns,
  useSaveRule,
  useToggleRule,
  type RuleDto,
  type RunDto,
} from './use-automations';

export function AutomationsPage() {
  const { t } = useI18n();
  const { boardId = '' } = useParams();
  const board = useBoardDetail(boardId);
  const [tab, setTab] = useState<'rules' | 'log'>('rules');
  usePageTitle(t('auto.title'));

  if (board.error instanceof ApiError && board.error.status === 403) return <ForbiddenPage />;
  if (board.error instanceof ApiError && board.error.status === 404) return <NotFoundPage />;
  if (board.isError)
    return <ErrorState title={t('board.error.title')} error={board.error} onRetry={() => void board.refetch()} />;
  if (board.isPending) return <Skeleton height={200} />;
  if (board.data.role !== 'OWNER') return <ForbiddenPage />;

  return (
    <div className="screen">
      <h1 className="visually-hidden">{t('auto.title')}</h1>
      <div className="screen__bar">
        <Link className="btn btn--sm btn--quiet" to={`/boards/${boardId}`}>
          <ArrowLeft size={14} aria-hidden="true" /> {board.data.name}
        </Link>
        <div className="tabs" role="tablist" aria-label={t('auto.title')}>
          {(['rules', 'log'] as const).map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              className="tabs__tab"
              onClick={() => setTab(name)}
            >
              {t(name === 'rules' ? 'auto.rules' : 'auto.log')}
            </button>
          ))}
        </div>
      </div>
      <div className="screen__body">{tab === 'rules' ? <Rules board={board.data} /> : <Log board={board.data} />}</div>
    </div>
  );
}

function useDescribe(board: BoardDetail) {
  const { t } = useI18n();
  const column = (id: string) => board.columns.find((entry) => entry.id === id)?.name ?? '?';
  const label = (id: string) => board.labels.find((entry) => entry.id === id)?.name ?? '?';
  const member = (id: string | null) =>
    id ? (board.members.find((entry) => entry.userId === id)?.name ?? '?') : t('card.unassigned');

  const trigger = (value: Trigger): string => {
    switch (value.type) {
      case 'card.moved':
        return value.columnId
          ? t('auto.desc.movedTo', { column: column(value.columnId) })
          : t('auto.trigger.card.moved');
      case 'card.field_changed':
        return value.field
          ? t('auto.desc.fieldChanged', { field: t(`field.${value.field}` as 'field.title') })
          : t('auto.trigger.card.field_changed');
      default:
        return t(`auto.trigger.${value.type}`);
    }
  };
  const condition = (value: Condition): string => {
    switch (value.field) {
      case 'priority':
        return `${t('auto.cond.priority')} ${t(`auto.op.${value.op}`)} ${t(`priority.${value.value}` as 'priority.LOW')}`;
      case 'label':
        return `${t('auto.cond.label')} ${t(`auto.op.${value.op}`)} ${label(value.value)}`;
      case 'assignee':
        return 'value' in value
          ? `${t('auto.cond.assignee')} ${t(`auto.op.${value.op}`)} ${member(value.value)}`
          : `${t('auto.cond.assignee')} ${t(`auto.op.${value.op}`)}`;
      case 'column':
        return `${t('auto.cond.column')} ${t(`auto.op.${value.op}`)} ${column(value.value)}`;
      case 'inDoneColumn':
        return value.value ? t('auto.inDone') : t('auto.notInDone');
    }
  };
  const action = (value: Action): string => {
    switch (value.type) {
      case 'assign':
        return `${t('auto.action.assign')}: ${member(value.assigneeId)}`;
      case 'priority':
        return `${t('auto.action.priority')}: ${t(`priority.${value.priority}` as 'priority.LOW')}`;
      case 'addLabel':
      case 'removeLabel':
        return `${t(`auto.action.${value.type}`)}: ${label(value.labelId)}`;
      case 'move':
        return `${t('auto.action.move')}: ${column(value.columnId)}`;
      case 'addChecklistItem':
        return `${t('auto.action.addChecklistItem')}: ${value.text}`;
      case 'checkAllChecklist':
        return t('auto.action.checkAllChecklist');
      case 'comment':
        return `${t('auto.action.comment')}: ${value.body}`;
      case 'email':
        return `${t('auto.action.email')}: ${value.subject}`;
    }
  };
  return { trigger, condition, action };
}

function Rules({ board }: { board: BoardDetail }) {
  const { t } = useI18n();
  const rules = useRules(board.id);
  const save = useSaveRule(board.id);
  const toggle = useToggleRule(board.id);
  const remove = useDeleteRule(board.id);
  const describe = useDescribe(board);
  const [editing, setEditing] = useState<{ rule: RuleDto | null } | null>(null);

  const toDraft = (rule: RuleDto): RuleDraft => ({
    name: rule.name,
    enabled: rule.enabled,
    trigger: rule.trigger as unknown as Trigger,
    conditions: rule.conditions as unknown as Condition[],
    actions: rule.actions as unknown as Action[],
  });

  return (
    <>
      <div className="toolbar">
        <span className="topbar__spacer" />
        <button type="button" className="btn btn--primary" onClick={() => setEditing({ rule: null })}>
          <Plus size={16} aria-hidden="true" />
          <span>{t('auto.newRule')}</span>
        </button>
      </div>
      {rules.isPending && <Skeleton height={120} />}
      {rules.isError && <ErrorState title={t('auto.error')} error={rules.error} onRetry={() => void rules.refetch()} />}
      {rules.data?.length === 0 && <State icon={Zap} title={t('auto.empty.title')} body={t('auto.empty.body')} />}
      <ul className="rules">
        {rules.data?.map((rule) => (
          <li key={rule.id} className="card rule">
            <div className="rule__head">
              <h2>{rule.name}</h2>
              <label className="check">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(event) => toggle.mutate({ id: rule.id, enabled: event.target.checked })}
                />
                <span>{rule.enabled ? t('auto.enabled') : t('auto.disabled')}</span>
              </label>
              <button
                type="button"
                className="icon-btn"
                aria-label={`${t('auto.editRule')}: ${rule.name}`}
                onClick={() => setEditing({ rule })}
              >
                <Pencil size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`${t('auto.deleteRule')}: ${rule.name}`}
                onClick={() => remove.mutate(rule.id)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
            <p>
              <strong>{t('auto.when')}</strong> {describe.trigger(rule.trigger as unknown as Trigger)}
            </p>
            {rule.conditions.length > 0 && (
              <p>
                <strong>{t('auto.if')}</strong>{' '}
                {(rule.conditions as unknown as Condition[]).map(describe.condition).join('; ')}
              </p>
            )}
            <p>
              <strong>{t('auto.then')}</strong> {(rule.actions as unknown as Action[]).map(describe.action).join('; ')}
            </p>
          </li>
        ))}
      </ul>
      <RuleDialog
        board={board}
        open={editing !== null}
        initial={editing?.rule ? toDraft(editing.rule) : null}
        busy={save.isPending}
        error={save.isError}
        onClose={() => setEditing(null)}
        onSave={(draft) => save.mutate({ id: editing?.rule?.id, draft }, { onSuccess: () => setEditing(null) })}
      />
    </>
  );
}

function Log({ board }: { board: BoardDetail }) {
  const { t, locale } = useI18n();
  const rules = useRules(board.id);
  const [filters, setFilters] = useState({ ruleId: '', status: '' });
  const runs = useRuns(board.id, filters);
  const items: RunDto[] = runs.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <div className="toolbar">
        <label className="visually-hidden" htmlFor="log-rule">
          {t('auto.filterRule')}
        </label>
        <select
          id="log-rule"
          className="select"
          value={filters.ruleId}
          onChange={(event) => setFilters({ ...filters, ruleId: event.target.value })}
        >
          <option value="">{t('auto.allRules')}</option>
          {rules.data?.map((rule) => (
            <option key={rule.id} value={rule.id}>
              {rule.name}
            </option>
          ))}
        </select>
        <label className="visually-hidden" htmlFor="log-status">
          {t('auto.filterResult')}
        </label>
        <select
          id="log-status"
          className="select"
          value={filters.status}
          onChange={(event) => setFilters({ ...filters, status: event.target.value })}
        >
          <option value="">{t('auto.allResults')}</option>
          {(['SUCCESS', 'FAILED', 'SKIPPED', 'QUEUED', 'RUNNING'] as const).map((status) => (
            <option key={status} value={status}>
              {t(`auto.status.${status}`)}
            </option>
          ))}
        </select>
      </div>
      {runs.isPending && <Skeleton height={120} />}
      {runs.isError && <ErrorState title={t('auto.error')} error={runs.error} onRetry={() => void runs.refetch()} />}
      {runs.isSuccess && items.length === 0 && <State icon={Zap} title={t('auto.log.empty')} />}
      {items.length > 0 && (
        <table className="runlog">
          <thead>
            <tr>
              <th scope="col">{t('auto.col.time')}</th>
              <th scope="col">{t('auto.col.rule')}</th>
              <th scope="col">{t('auto.col.card')}</th>
              <th scope="col">{t('auto.col.result')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((run) => (
              <tr key={run.id} className={run.status === 'FAILED' ? 'runlog__failed' : undefined}>
                <td>
                  {new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(
                    new Date(run.createdAt),
                  )}
                </td>
                <td>{run.ruleName}</td>
                <td>
                  {run.cardId ? (
                    <Link to={`/boards/${board.id}?card=${run.cardId}`}>{run.cardTitle}</Link>
                  ) : (
                    (run.cardTitle ?? '—')
                  )}
                </td>
                <td>
                  <span className={`badge badge--${run.status.toLowerCase()}`}>
                    {t(`auto.status.${run.status as 'SUCCESS'}`)}
                  </span>
                  {run.error && <span className="runlog__error"> {run.error}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {runs.hasNextPage && (
        <button
          type="button"
          className="btn"
          disabled={runs.isFetchingNextPage}
          onClick={() => void runs.fetchNextPage()}
        >
          {t('comments.loadMore')}
        </button>
      )}
    </>
  );
}
