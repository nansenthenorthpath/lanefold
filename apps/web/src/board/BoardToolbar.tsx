import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Columns3,
  Download,
  Ellipsis,
  FileUp,
  LayoutList,
  Menu,
  Plus,
  Search,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api, unwrap } from '../api/client';
import { useI18n } from '../i18n/i18n';
import { activeCount, type SearchState } from '../search/search-state';
import { Glass } from '../ui/Glass';
import { useIsPhone } from '../ui/hooks';
import { Popover } from '../ui/Popover';
import { Avatar } from '../ui/Avatar';
import { isFull, type BoardDetail } from './board-cache';
import { useOtherViewers } from './presence';

interface Props {
  board: BoardDetail;
  state: SearchState;
  effectiveView: 'board' | 'list';
  filtersOpen: boolean;
  canEdit: boolean;
  onFiltersToggle: () => void;
  onChange: (next: SearchState) => void;
  onAddColumn: () => void;
  onNewCard: () => void;
  onExport: () => void;
}

export function BoardToolbar({
  board,
  state,
  effectiveView,
  filtersOpen,
  canEdit,
  onFiltersToggle,
  onChange,
  onAddColumn,
  onNewCard,
  onExport,
}: Props) {
  const { t } = useI18n();
  const phone = useIsPhone();
  const shell = useOutletContext<{ openDrawer?: () => void } | null>();
  const [draft, setDraft] = useState(state.q);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => setDraft(state.q), [state.q]);
  useEffect(() => {
    if (draft === latest.current.q) return;
    const timer = window.setTimeout(() => onChange({ ...latest.current, q: draft }), 250);
    return () => window.clearTimeout(timer);
  }, [draft, onChange]);

  const viewers = useOtherViewers(board.id);
  const count = activeCount(state);
  const atLimit = board.columns.filter(isFull).length;

  const views = (
    <div className="segmented" role="group" aria-label={t('search.view')}>
      <button
        type="button"
        className={`segmented__item${effectiveView === 'board' ? ' is-on' : ''}`}
        aria-pressed={effectiveView === 'board'}
        aria-label={t('search.viewBoard')}
        onClick={() => onChange({ ...state, view: 'board' })}
      >
        <Columns3 size={15} aria-hidden="true" />
        {!phone && <span className="hide-narrow">{t('search.viewBoard')}</span>}
      </button>
      <button
        type="button"
        className={`segmented__item${effectiveView === 'list' ? ' is-on' : ''}`}
        aria-pressed={effectiveView === 'list'}
        aria-label={t('search.viewList')}
        onClick={() => onChange({ ...state, view: 'list' })}
      >
        <LayoutList size={15} aria-hidden="true" />
        {!phone && <span className="hide-narrow">{t('search.viewList')}</span>}
      </button>
    </div>
  );

  const filterButton = (
    <button
      type="button"
      className={`btn btn--sm${filtersOpen ? ' btn--active' : ''}`}
      aria-expanded={filtersOpen}
      aria-label={t('search.filters')}
      onClick={onFiltersToggle}
    >
      <SlidersHorizontal size={15} aria-hidden="true" />
      {!phone && <span className="hide-narrow">{t('search.filters')}</span>}
      {count > 0 && <span className="count-badge num">{count}</span>}
    </button>
  );

  const overflow = (
    <Popover
      label={t('board.more')}
      placement="bottom-end"
      trigger={(props) => (
        <button type="button" className="icon-btn" aria-label={t('board.more')} {...props}>
          <Ellipsis size={17} aria-hidden="true" />
        </button>
      )}
    >
      {(close) => (
        <>
          {canEdit && (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                close();
                onAddColumn();
              }}
            >
              <Plus size={15} aria-hidden="true" />
              {t('board.addColumn')}
            </button>
          )}
          {board.role === 'OWNER' && (
            <Link role="menuitem" className="menu-item" to={`/boards/${board.id}/automations`} onClick={close}>
              <Zap size={15} aria-hidden="true" />
              {t('auto.open')}
            </Link>
          )}
          {board.role === 'OWNER' && (
            <Link role="menuitem" className="menu-item" to={`/boards/${board.id}/import`} onClick={close}>
              <FileUp size={15} aria-hidden="true" />
              {t('import.menu')}
            </Link>
          )}
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              close();
              onExport();
            }}
          >
            <Download size={15} aria-hidden="true" />
            {count > 0 || state.q ? t('export.filtered') : t('export.all')}
          </button>
        </>
      )}
    </Popover>
  );

  return (
    <div className="board-bar">
      <Glass as="div" size="md" className="toolbar-capsule" role="toolbar" aria-label={t('board.toolbar')}>
        {phone && (
          <button type="button" className="icon-btn" aria-label={t('nav.menu')} onClick={() => shell?.openDrawer?.()}>
            <Menu size={18} aria-hidden="true" />
          </button>
        )}
        <BoardTitle board={board} />
        {views}
        {!phone && (
          <div className="searchfield" role="search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={draft}
              placeholder={t('search.placeholder')}
              aria-label={t('search.label')}
              onChange={(event) => setDraft(event.target.value)}
            />
            {draft && (
              <button
                type="button"
                className="icon-btn icon-btn--sm"
                aria-label={t('search.clear')}
                onClick={() => setDraft('')}
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {filterButton}
        <span className="toolbar-spacer" />
        {viewers.length > 0 && (
          <ul className="presence" aria-label={t('presence.viewing', { count: viewers.length })}>
            {viewers.slice(0, 4).map((viewer) => (
              <li key={viewer.userId} title={viewer.name}>
                <Avatar name={viewer.name} seed={viewer.userId} size={24} />
                <span className="visually-hidden">{viewer.name}</span>
              </li>
            ))}
            {viewers.length > 4 && <li className="presence__more num">+{viewers.length - 4}</li>}
          </ul>
        )}
        {!phone && atLimit > 0 && (
          <span className="wip-chip" title={t('board.wipSummaryHint')}>
            <span className="wip-dot" aria-hidden="true" />
            {t('board.wipSummary', { count: atLimit })}
          </span>
        )}
        {!phone && board.role === 'OWNER' && (
          <Link
            className="icon-btn"
            to={`/boards/${board.id}/automations`}
            aria-label={t('auto.open')}
            title={t('auto.open')}
          >
            <Zap size={16} aria-hidden="true" />
          </Link>
        )}
        {overflow}
        {canEdit && !phone && (
          <button type="button" className="btn btn--primary btn--sm" onClick={onNewCard}>
            <Plus size={15} aria-hidden="true" />
            {t('board.newCard')}
            <kbd className="btn__key">C</kbd>
          </button>
        )}
      </Glass>
      {phone && filtersOpen && (
        <div className="searchfield searchfield--phone" role="search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={draft}
            placeholder={t('search.placeholder')}
            aria-label={t('search.label')}
            onChange={(event) => setDraft(event.target.value)}
          />
          {draft && (
            <button
              type="button"
              className="icon-btn icon-btn--sm"
              aria-label={t('search.clear')}
              onClick={() => setDraft('')}
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function BoardTitle({ board }: { board: BoardDetail }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(board.name);
  const rename = useMutation({
    mutationFn: (name: string) =>
      unwrap(api.PATCH('/api/boards/{boardId}', { params: { path: { boardId: board.id } }, body: { name } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['boards'] });
      await queryClient.invalidateQueries({ queryKey: ['board', board.id] });
    },
  });
  useEffect(() => setValue(board.name), [board.name]);

  const commit = () => {
    setEditing(false);
    const next = value.trim();
    if (next && next !== board.name) rename.mutate(next);
    else setValue(board.name);
  };

  if (board.role === 'OWNER' && editing) {
    return (
      <input
        className="board-title board-title--input"
        value={value}
        maxLength={120}
        aria-label={t('board.rename')}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') {
            setValue(board.name);
            setEditing(false);
          }
        }}
      />
    );
  }
  return board.role === 'OWNER' ? (
    <button type="button" className="board-title" title={t('board.rename')} onClick={() => setEditing(true)}>
      {board.name}
    </button>
  ) : (
    <span className="board-title board-title--static">{board.name}</span>
  );
}
