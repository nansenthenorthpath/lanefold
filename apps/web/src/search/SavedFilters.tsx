import { Check, Pencil, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n/i18n';
import { isFiltering, type SearchState } from './search-state';
import { applySaved, queryOf, sameQuery, useSavedFilters, type SavedFilter } from './use-saved-filters';

interface Props {
  boardId: string;
  state: SearchState;
  onApply: (next: SearchState) => void;
}

export function SavedFilters({ boardId, state, onApply }: Props) {
  const { t } = useI18n();
  const { list, create, update, remove } = useSavedFilters(boardId);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const filters = list.data ?? [];
  const current = queryOf(state);
  const canSave = isFiltering(state);

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed || !canSave) return;
    create.mutate({ name: trimmed, query: current }, { onSuccess: () => setName('') });
  };

  const commitRename = () => {
    if (!editing) return;
    const next = editing.name.trim();
    const before = filters.find((filter) => filter.id === editing.id);
    setEditing(null);
    if (next && before && next !== before.name) update.mutate({ id: editing.id, name: next });
  };

  const row = (filter: SavedFilter) => {
    const active = sameQuery(filter.query, current);
    if (editing?.id === filter.id) {
      return (
        <li key={filter.id} className="saved__row">
          <input
            className="input saved__input"
            value={editing.name}
            maxLength={60}
            autoFocus
            aria-label={t('saved.rename')}
            onChange={(event) => setEditing({ id: filter.id, name: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitRename();
              if (event.key === 'Escape') setEditing(null);
            }}
          />
          <button
            type="button"
            className="icon-btn icon-btn--sm"
            aria-label={t('saved.confirmRename')}
            onClick={commitRename}
          >
            <Check size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn--sm"
            aria-label={t('saved.cancel')}
            onClick={() => setEditing(null)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </li>
      );
    }
    return (
      <li key={filter.id} className={`saved__row${active ? ' is-active' : ''}`}>
        <button
          type="button"
          className="saved__apply"
          aria-pressed={active}
          title={t('saved.apply', { name: filter.name })}
          onClick={() => onApply(applySaved(state, filter))}
        >
          {filter.name}
        </button>
        <button
          type="button"
          className="icon-btn icon-btn--sm"
          aria-label={t('saved.rename')}
          title={t('saved.rename')}
          onClick={() => setEditing({ id: filter.id, name: filter.name })}
        >
          <Pencil size={13} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn icon-btn--sm"
          aria-label={t('saved.delete', { name: filter.name })}
          title={t('saved.deleteShort')}
          onClick={() => remove.mutate(filter.id)}
        >
          <Trash2 size={13} aria-hidden="true" />
        </button>
      </li>
    );
  };

  return (
    <fieldset className="facet saved">
      <legend>{t('saved.title')}</legend>
      {list.isError && <p className="saved__note">{t('saved.loadError')}</p>}
      {list.isSuccess && filters.length === 0 && <p className="saved__note">{t('saved.empty')}</p>}
      {filters.length > 0 && <ul className="saved__list">{filters.map(row)}</ul>}
      <form
        className="saved__form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <input
          className="input saved__input"
          value={name}
          maxLength={60}
          aria-label={t('saved.name')}
          disabled={!canSave}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="btn btn--sm" disabled={!canSave || !name.trim() || create.isPending}>
          {t('saved.save')}
        </button>
      </form>
      {!canSave && <p className="saved__note">{t('saved.hint')}</p>}
    </fieldset>
  );
}
