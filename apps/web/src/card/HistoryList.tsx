import { useI18n } from '../i18n/i18n';
import { useFormat } from './format';
import type { BoardDetail } from '../board/board-cache';
import type { ActivityItem } from './use-card';

interface Props {
  board: BoardDetail;
  items: ActivityItem[];
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}

export function HistoryList({ board, items, hasMore, loadingMore, onLoadMore }: Props) {
  const { t, locale } = useI18n();
  const { show, fieldName, memberName, columnName } = useFormat(board);

  const checklistLine = (changes: { action?: string; text?: string; from?: string }) =>
    t(`history.checklist.${changes.action ?? 'added'}` as 'history.checklist.added', {
      text: changes.text ?? '',
      from: changes.from ?? '',
    });

  return (
    <div className="history">
      {items.length === 0 && <p className="column__note">{t('card.historyEmpty')}</p>}
      <ol className="history__list">
        {items.map((item) => {
          const changes = Object.entries(item.changes as Record<string, { from: unknown; to: unknown }>);
          const moved =
            item.kind === 'moved' ? (item.changes as Record<string, { from?: unknown; to?: unknown }>) : null;
          return (
            <li key={item.id} className="history__item">
              <p className="history__line">
                <strong>{item.actorId ? memberName(item.actorId) : (item.source ?? t('history.someone'))}</strong>{' '}
                {item.kind === 'created' && t('history.created')}
                {item.kind === 'moved' &&
                  moved?.columnId &&
                  t('history.moved', { from: columnName(moved.columnId.from), to: columnName(moved.columnId.to) })}
                {item.kind === 'moved' && !moved?.columnId && t('history.reordered')}
                {item.kind === 'updated' && t('history.updated')}
                {item.kind === 'archived' && t('history.archived')}
                {item.kind === 'restored' && t('history.restored')}
                {item.kind === 'dependency' && t('history.dependency')}
                {item.source && (
                  <span className="history__source"> ({t('history.source', { source: item.source })})</span>
                )}
                {item.kind === 'checklist' &&
                  checklistLine(item.changes as { action?: string; text?: string; from?: string })}
                <time className="history__time" dateTime={item.createdAt}>
                  {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
                    new Date(item.createdAt),
                  )}
                </time>
              </p>
              {item.kind === 'dependency' && (
                <ul className="history__changes">
                  {changes.map(([field, change]) => {
                    const target = (change.to ?? change.from) as { title?: string } | null;
                    return (
                      <li key={field}>
                        <span className="history__field">
                          {field === 'blocks' ? t('deps.blocks') : t('deps.blockedBy')}
                        </span>
                        <span className={change.to ? 'history__to' : 'history__from'}>{target?.title ?? ''}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {item.kind === 'updated' && (
                <ul className="history__changes">
                  {changes.map(([field, change]) => (
                    <li key={field}>
                      <span className="history__field">{fieldName(field)}</span>
                      <span className="history__from">{show(field, change.from)}</span>
                      <span aria-hidden="true">→</span>
                      <span className="history__to">{show(field, change.to)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      {hasMore && (
        <button type="button" className="btn" disabled={loadingMore} onClick={onLoadMore}>
          {t('card.loadOlder')}
        </button>
      )}
    </div>
  );
}
