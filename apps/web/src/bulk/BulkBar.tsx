import { Archive, ArchiveRestore, CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '../api/errors';
import type { BoardDetail } from '../board/board-cache';
import { Dialog } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';
import { Glass } from '../ui/Glass';
import { useRunBulk, type BulkActionInput, type BulkJob, type BulkSelection } from './use-bulk';

type Choice = 'assign' | 'priority' | 'addLabel' | 'removeLabel' | 'move' | 'archive' | 'restore';

interface Props {
  board: BoardDetail;
  count: number;
  selection: BulkSelection;
  byFilter: boolean;
  onDone: (job: BulkJob) => void;
  onClear: () => void;
}

export function BulkBar({ board, count, selection, byFilter, onDone, onClear }: Props) {
  const { t } = useI18n();
  const toast = useToast();
  const run = useRunBulk(board.id);
  const [choice, setChoice] = useState<Choice>('priority');
  const [value, setValue] = useState('MEDIUM');
  const [confirm, setConfirm] = useState<BulkActionInput | null>(null);

  const defaults: Record<Choice, string> = {
    assign: '',
    priority: 'MEDIUM',
    addLabel: board.labels[0]?.id ?? '',
    removeLabel: board.labels[0]?.id ?? '',
    move: board.columns[0]?.id ?? '',
    archive: '',
    restore: '',
  };

  const action = (): BulkActionInput | null => {
    switch (choice) {
      case 'assign':
        return { type: 'assign', assigneeId: value === '' ? null : value };
      case 'priority':
        return { type: 'priority', priority: value };
      case 'addLabel':
        return value ? { type: 'labels', add: [value], remove: [] } : null;
      case 'removeLabel':
        return value ? { type: 'labels', add: [], remove: [value] } : null;
      case 'move':
        return value ? { type: 'move', columnId: value } : null;
      case 'archive':
        return { type: 'archive' };
      case 'restore':
        return { type: 'restore' };
    }
  };

  const submit = (input: BulkActionInput) => {
    setConfirm(null);
    run.mutate(
      { selection, action: input },
      {
        onSuccess: (job) => onDone(job),
        onError: (error) =>
          toast.show(
            error instanceof ApiError && error.code === 'EMPTY_SELECTION' ? t('bulk.empty') : t('error.generic'),
            'error',
          ),
      },
    );
  };

  const apply = () => {
    const input = action();
    if (!input) return;
    if (byFilter || count > 20) setConfirm(input);
    else submit(input);
  };

  return (
    <Glass as="div" size="md" className="bulkbar" role="region" aria-label={t('bulk.title')}>
      <span className="bulkbar__count">
        <CheckCheck size={16} aria-hidden="true" /> {t('bulk.selected', { count })}
      </span>
      <label className="visually-hidden" htmlFor="bulk-action">
        {t('bulk.action')}
      </label>
      <select
        id="bulk-action"
        className="select"
        value={choice}
        onChange={(event) => {
          const next = event.target.value as Choice;
          setChoice(next);
          setValue(defaults[next]);
        }}
      >
        <option value="priority">{t('bulk.setPriority')}</option>
        <option value="assign">{t('bulk.setAssignee')}</option>
        {board.labels.length > 0 && <option value="addLabel">{t('bulk.addLabel')}</option>}
        {board.labels.length > 0 && <option value="removeLabel">{t('bulk.removeLabel')}</option>}
        <option value="move">{t('bulk.moveTo')}</option>
        <option value="archive">{t('bulk.archive')}</option>
        <option value="restore">{t('bulk.restore')}</option>
      </select>
      {choice === 'priority' && (
        <select
          className="select"
          aria-label={t('card.priority')}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        >
          {(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const).map((priority) => (
            <option key={priority} value={priority}>
              {t(`priority.${priority}`)}
            </option>
          ))}
        </select>
      )}
      {choice === 'assign' && (
        <select
          className="select"
          aria-label={t('card.assignee')}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        >
          <option value="">{t('card.unassigned')}</option>
          {board.members.map((member) => (
            <option key={member.userId} value={member.userId}>
              {member.name}
            </option>
          ))}
        </select>
      )}
      {(choice === 'addLabel' || choice === 'removeLabel') && (
        <select
          className="select"
          aria-label={t('card.labels')}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        >
          {board.labels.map((label) => (
            <option key={label.id} value={label.id}>
              {label.name}
            </option>
          ))}
        </select>
      )}
      {choice === 'move' && (
        <select
          className="select"
          aria-label={t('field.columnId')}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        >
          {board.columns.map((column) => (
            <option key={column.id} value={column.id}>
              {column.name}
            </option>
          ))}
        </select>
      )}
      <button type="button" className="btn btn--primary" disabled={run.isPending} onClick={apply}>
        {choice === 'restore' ? (
          <ArchiveRestore size={16} aria-hidden="true" />
        ) : choice === 'archive' ? (
          <Archive size={16} aria-hidden="true" />
        ) : null}
        <span>{run.isPending ? t('bulk.applying') : t('bulk.apply')}</span>
      </button>
      <button type="button" className="btn btn--ghost" onClick={onClear}>
        {t('bulk.clear')}
      </button>

      <Dialog open={confirm !== null} title={t('bulk.confirmTitle')} onClose={() => setConfirm(null)}>
        <p>{byFilter ? t('bulk.confirmFilter', { count }) : t('bulk.confirmIds', { count })}</p>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setConfirm(null)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn--primary" onClick={() => confirm && submit(confirm)}>
            {t('bulk.apply')}
          </button>
        </div>
      </Dialog>
    </Glass>
  );
}
