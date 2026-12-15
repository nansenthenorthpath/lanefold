import { useVirtualizer } from '@tanstack/react-virtual';
import { CalendarDays, SearchX } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { ErrorState, State } from '../components/StateViews';
import { Skeleton } from '../components/Skeleton';
import type { BoardDetail, Card } from '../board/board-cache';
import { useI18n } from '../i18n/i18n';
import { Highlighted } from './highlight';
import { clearFilters, type SearchState } from './search-state';
import type { useSearch } from './use-search';

const ROW = 84;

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
      <div ref={scroller} className="results" tabIndex={0} aria-label={t('search.results')}>
        <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
          {rows.map((row) => {
            const item = items[row.index];
            if (!item) return null;
            const { card, highlight } = item;
            const column = board.columns.find((entry) => entry.id === card.columnId);
            const assignee = board.members.find((member) => member.userId === card.assigneeId);
            const labels = board.labels.filter((label) => card.labelIds.includes(label.id));
            return (
              <article
                key={card.id}
                className="result"
                role="button"
                tabIndex={0}
                style={{ transform: `translateY(${row.start}px)`, height: ROW }}
                onClick={() => onOpenCard(card)}
                onKeyDown={(event) => event.key === 'Enter' && onOpenCard(card)}
              >
                <div className="result__head">
                  {canSelect && (
                    <input
                      type="checkbox"
                      className="result__check"
                      checked={byFilter || selected.has(card.id)}
                      disabled={byFilter}
                      aria-label={t('bulk.selectCard', { title: card.title })}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                      onChange={() => onToggle(card.id)}
                    />
                  )}
                  <h3 className="result__title">
                    <Highlighted text={card.title} ranges={highlight.title} />
                  </h3>
                </div>
                {highlight.snippet && (
                  <p className="result__snippet">
                    <Highlighted text={highlight.snippet} ranges={highlight.snippetRanges} />
                  </p>
                )}
                <div className="result__meta">
                  {column && <span className="badge">{column.name}</span>}
                  {card.archivedAt && <span className="badge badge--muted">{t('search.archived')}</span>}
                  <span>{t(`priority.${card.priority}`)}</span>
                  {assignee && <span>{assignee.name}</span>}
                  {labels.map((label) => (
                    <span key={label.id} className="tile__label" style={{ borderColor: label.color }}>
                      <span className="tile__dot" style={{ background: label.color }} />
                      {label.name}
                    </span>
                  ))}
                  {card.deadline && (
                    <span className="tile__deadline">
                      <CalendarDays size={13} aria-hidden="true" />
                      {new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(
                        new Date(card.deadline),
                      )}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        {search.isFetchingNextPage && <p className="column__note">{t('board.loadingMore')}</p>}
      </div>
    </div>
  );
}
