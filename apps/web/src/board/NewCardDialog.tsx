import { useState, type FormEvent } from 'react';
import { Dialog } from '../components/Dialog';
import { useI18n } from '../i18n/i18n';
import { createStore } from '../ui/hooks';
import type { BoardDetail } from './board-cache';
import { useCreateCard } from './use-board-mutations';

const lastColumn = createStore<Record<string, string>>('lanefold.lastColumn', {});

export function NewCardDialog({ board, open, onClose }: { board: BoardDetail; open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const remembered = lastColumn.get()[board.id];
  const initial = board.columns.find((column) => column.id === remembered)?.id ?? board.columns[0]?.id ?? '';
  const [title, setTitle] = useState('');
  const [columnId, setColumnId] = useState(initial);
  const create = useCreateCard(board.id, board.columns);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || !columnId) return;
    create.mutate(
      { title: trimmed, columnId },
      {
        onSuccess: () => {
          lastColumn.set({ ...lastColumn.get(), [board.id]: columnId });
          setTitle('');
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open={open} title={t('board.newCard')} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="new-card-title">{t('board.cardTitle')}</label>
          <input
            id="new-card-title"
            className="input"
            autoFocus
            maxLength={300}
            value={title}
            placeholder={t('board.cardTitlePlaceholder')}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="new-card-column">{t('board.column')}</label>
          <select
            id="new-card-column"
            className="select"
            value={columnId}
            onChange={(event) => setColumnId(event.target.value)}
          >
            {board.columns.map((column) => (
              <option key={column.id} value={column.id}>
                {column.name}
              </option>
            ))}
          </select>
        </div>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn--primary" disabled={create.isPending || title.trim() === ''}>
            {t('board.addCardSubmit')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
