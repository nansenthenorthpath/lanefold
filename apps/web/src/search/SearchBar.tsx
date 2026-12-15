import { LayoutList, Columns3, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/i18n';
import { activeCount, type SearchState } from './search-state';

interface Props {
  state: SearchState;
  effectiveView: 'board' | 'list';
  filtersOpen: boolean;
  onFiltersToggle: () => void;
  onChange: (next: SearchState) => void;
}

export function SearchBar({ state, effectiveView, filtersOpen, onFiltersToggle, onChange }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(state.q);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => setDraft(state.q), [state.q]);
  useEffect(() => {
    if (draft === latest.current.q) return;
    const timer = window.setTimeout(() => onChange({ ...latest.current, q: draft }), 250);
    return () => window.clearTimeout(timer);
  }, [draft, onChange]);

  const count = activeCount(state);
  return (
    <div className="toolbar" role="search">
      <div className="searchbox">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          className="searchbox__input"
          value={draft}
          placeholder={t('search.placeholder')}
          aria-label={t('search.label')}
          onChange={(event) => setDraft(event.target.value)}
        />
        {draft && (
          <button type="button" className="icon-btn" aria-label={t('search.clear')} onClick={() => setDraft('')}>
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <button
        type="button"
        className={`btn${filtersOpen ? ' btn--active' : ''}`}
        aria-expanded={filtersOpen}
        onClick={onFiltersToggle}
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        <span>{t('search.filters')}</span>
        {count > 0 && <span className="badge">{count}</span>}
      </button>
      <div className="segmented" role="group" aria-label={t('search.view')}>
        <button
          type="button"
          aria-pressed={effectiveView === 'board'}
          onClick={() => onChange({ ...state, view: 'board' })}
        >
          <Columns3 size={16} aria-hidden="true" />
          <span>{t('search.viewBoard')}</span>
        </button>
        <button
          type="button"
          aria-pressed={effectiveView === 'list'}
          onClick={() => onChange({ ...state, view: 'list' })}
        >
          <LayoutList size={16} aria-hidden="true" />
          <span>{t('search.viewList')}</span>
        </button>
      </div>
    </div>
  );
}
