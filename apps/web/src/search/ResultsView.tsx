import { useVirtualizer } from '@tanstack/react-virtual';
import { SearchX } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ErrorState, State } from '../components/StateViews';
import { Skeleton } from '../components/Skeleton';
import type { BoardDetail, Card } from '../board/board-cache';
import { useI18n } from '../i18n/i18n';
import { Highlighted } from './highlight';
import { clearFilters, type SearchState } from './search-state';
import type { useSearch } from './use-search';

const ROW = 44;

interface Props {
  board: BoardDetail;
  state: SearchState;
  search: ReturnType<typeof useSearch>;
  onChange: (next: SearchState) => void;
  onOpenCard: (card: Card) => void;
  canSelect: boolean;
  selected: ReadonlySet<string>;
  byFilter: boolean;
  onToggle: (id: string) => void;
  onToggleLoaded: (ids: string[], on: boolean) => void;
  onSelectAllByFilter: () => void;
}

export function ResultsView({
  board,
  state,
  search,
  onChange,
  onOpenCard,
  canSelect,
  selected,
  byFilter,
  onToggle,
  onToggleLoaded,
  onSelectAllByFilter,
}: Props) {
  const { t, locale } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const items = search.data?.pages.flatMap((page) => page.items) ?? [];
  const total = search.data?.pages[0]?.total ?? 0;

  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    overscan: 8,
  });
  const rows = virtual.getVirtualItems();
  const [active, setActive] = useState(0);
  const current = Math.min(active, Math.max(items.length - 1, 0));
  const activeCard = items[current]?.card;
  const moveTo = (index: number) => {
    const next = Math.max(0, Math.min(index, items.length - 1));
    setActive(next);
    virtual.scrollToIndex(next, { align: 'auto' });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key;
    if (key === 'j' || key === 'ArrowDown') moveTo(current + 1);
    else if (key === 'k' || key === 'ArrowUp') moveTo(current - 1);
    else if (key === 'Home') moveTo(0);
    else if (key === 'End') moveTo(items.length - 1);
    else if (key === 'PageDown') moveTo(current + 10);
    else if (key === 'PageUp') moveTo(current - 10);
    else if (key === 'Enter' && activeCard) onOpenCard(activeCard);
    else if ((key === 'x' || key === ' ') && canSelect && activeCard && !byFilter) onToggle(activeCard.id);
    else return;
    event.preventDefault();
  };
  const last = rows.at(-1)?.index ?? 0;
  useEffect(() => {
    if (search.hasNextPage && !search.isFetchingNextPage && last >= items.length - 15) void search.fetchNextPage();
  }, [last, items.length, search]);

  if (search.isError)
    return <ErrorState title={t('search.error')} error={search.error} onRetry={() => void search.refetch()} />;
  if (search.isPending) {
    return (
      <div className="results" role="status" aria-label={t('common.loading')}>
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className="result" style={{ position: 'static' }}>
            <Skeleton width="55%" height={16} />
            <Skeleton width="85%" />
          </div>
        ))}
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <State
        icon={SearchX}
        title={t('search.empty.title')}
        body={t('search.empty.body')}
        action={
          <button type="button" className="btn" onClick={() => onChange(clearFilters(state))}>
            {t('search.clearAll')}
          </button>
        }
      />
    );
  }

  const columns = canSelect ? 'result--select' : '';
  return (
    <div className="results-wrap">
      <p className="results__total" aria-live="polite">
        {t('search.total', { count: total })}
      </p>
      {canSelect && (
        <div className="results__select">
          <label className="check">
            <input
              type="checkbox"
              checked={items.length > 0 && items.every((item) => selected.has(item.card.id))}
              onChange={(event) =>
                onToggleLoaded(
                  items.map((item) => item.card.id),
                  event.target.checked,
                )
              }
            />
            <span>{t('bulk.selectLoaded', { count: items.length })}</span>
          </label>
          {!byFilter && selected.size >= items.length && items.length > 0 && total > items.length && (
            <button type="button" className="link-btn" onClick={onSelectAllByFilter}>
              {t('bulk.selectAllMatching', { count: total })}
            </button>
          )}
        </div>
      )}
      <div className={`results__head ${columns}`} aria-hidden="true">
        {canSelect && <span />}
        <span>{t('search.colTitle')}</span>
        <span className="result__col--column">{t('board.column')}</span>
        <span>{t('search.priority')}</span>
        <span className="result__col--assignee">{t('search.assignee')}</span>
        <span className="result__col--labels">{t('search.labels')}</span>
        <span>{t('search.deadline')}</span>
      </div>
      <div
        ref={scroller}
        className="results"
        role="grid"
        tabIndex={0}
        aria-label={t('search.results')}
        aria-rowcount={total}
        aria-activedescendant={activeCard ? `result-${activeCard.id}` : undefined}
        onKeyDown={onKeyDown}
      >
        <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
          {rows.map((row) => {
            const item = items[row.index];
            if (!item) return null;
            const { card, highlight } = item;
            const column = board.columns.find((entry) => entry.id === card.columnId);
            const assignee = board.members.find((member) => member.userId === card.assigneeId);
            const labels = board.labels.filter((label) => card.labelIds.includes(label.id));
            return (
              <div
                key={card.id}
                id={`result-${card.id}`}
                className={`result ${columns}${row.index === current ? ' is-active' : ''}`}
                role="row"
                aria-rowindex={row.index + 1}
                aria-selected={canSelect ? byFilter || selected.has(card.id) : undefined}
                style={{ transform: `translateY(${row.start}px)`, height: ROW }}
                onClick={() => {
                  setActive(row.index);
                  onOpenCard(card);
                }}
              >
                {canSelect && (
                  <span role="gridcell" className="result__cell">
                    <input
                      type="checkbox"
                      className="result__check"
                      tabIndex={-1}
                      checked={byFilter || selected.has(card.id)}
                      disabled={byFilter}
                      aria-label={t('bulk.selectCard', { title: card.title })}
                      onClick={(event) => event.stopPropagation()}
                      onChange={() => onToggle(card.id)}
                    />
                  </span>
                )}
                <span role="gridcell" className="result__cell result__title">
                  <span className="result__name">
                    <Highlighted text={card.title} ranges={highlight.title} />
                  </span>
                  {highlight.snippet && (
                    <span className="result__snippet">
                      <Highlighted text={highlight.snippet} ranges={highlight.snippetRanges} />
                    </span>
                  )}
                  {card.archivedAt && <span className="badge badge--muted">{t('search.archived')}</span>}
                </span>
                <span role="gridcell" className="result__cell result__col--column">
                  {column?.name}
                </span>
                <span role="gridcell" className="result__cell">
                  {t(`priority.${card.priority}`)}
                </span>
                <span role="gridcell" className="result__cell result__col--assignee">
                  {assignee?.name}
                </span>
                <span role="gridcell" className="result__cell result__col--labels">
                  {labels.map((label) => (
                    <span key={label.id} className="ct__label" style={{ ['--tint' as string]: label.color }}>
                      {label.name}
                    </span>
                  ))}
                </span>
                <span role="gridcell" className="result__cell num">
                  {card.deadline
                    ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(
                        new Date(card.deadline),
                      )
                    : ''}
                </span>
              </div>
            );
          })}
        </div>
        {search.isFetchingNextPage && <p className="column__note">{t('board.loadingMore')}</p>}
      </div>
    </div>
  );
}
