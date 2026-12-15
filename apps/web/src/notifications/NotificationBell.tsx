import { Bell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ErrorState } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';
import {
  useMarkAllRead,
  useMarkRead,
  useNotificationList,
  useNotificationSocket,
  useUnreadCount,
  type NotificationItem,
} from './use-notifications';

export function NotificationBell() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useNotificationSocket();
  const unread = useUnreadCount();
  const list = useNotificationList(open);
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const count = unread.data ?? 0;
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const describe = (item: NotificationItem): string => {
    if (item.kind === 'SYSTEM') {
      const summary = item.summary as {
        kind?: string;
        changed?: number;
        skipped?: number;
        ruleName?: string;
        error?: string;
      };
      if (summary.kind === 'automation_failed')
        return t('notifications.automationFailed', { rule: summary.ruleName ?? '', error: summary.error ?? '' });
      return t('notifications.bulk', { changed: summary.changed ?? 0, skipped: summary.skipped ?? 0 });
    }
    const who = item.actorName ?? t('history.someone');
    const card = item.cardTitle ?? '';
    if (item.kind === 'MENTION') return t('notifications.mention', { who, card });
    if (item.kind === 'ASSIGNED') return t('notifications.assigned', { who, card });
    return item.eventCount > 1
      ? t('notifications.changedMany', { who, card, count: item.eventCount })
      : t('notifications.changed', { who, card });
  };

  const openItem = (item: NotificationItem) => {
    if (!item.read) markRead.mutate(item.id);
    setOpen(false);
    if (item.cardId) navigate(`/boards/${item.boardId}?card=${item.cardId}`);
    else if (item.kind === 'SYSTEM')
      navigate(`/boards/${item.boardId}?bulk=${(item.summary as { jobId?: string }).jobId ?? ''}`);
  };

  return (
    <div className="bell" ref={root}>
      <button
        type="button"
        className="btn btn--icon bell__button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count > 0 ? t('notifications.openUnread', { count }) : t('notifications.open')}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={18} aria-hidden="true" />
        {count > 0 && (
          <span className="bell__badge" aria-hidden="true">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>
      {open && (
        <section className="bell__panel" role="dialog" aria-label={t('notifications.title')}>
          <header className="bell__head">
            <h2>{t('notifications.title')}</h2>
            <button
              type="button"
              className="link-btn"
              disabled={count === 0 || markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              {t('notifications.readAll')}
            </button>
          </header>
          {list.isPending && <p className="column__note">{t('common.loading')}</p>}
          {list.isError && (
            <ErrorState title={t('notifications.error')} error={list.error} onRetry={() => void list.refetch()} />
          )}
          {list.isSuccess && items.length === 0 && <p className="column__note">{t('notifications.empty')}</p>}
          <ul className="bell__list">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`bell__item${item.read ? '' : ' bell__item--unread'}`}
                  onClick={() => openItem(item)}
                >
                  <span className="bell__text">{describe(item)}</span>
                  {item.kind === 'MENTION' && typeof item.summary.excerpt === 'string' && (
                    <span className="bell__excerpt">{item.summary.excerpt}</span>
                  )}
                  <span className="bell__meta">
                    {item.boardName} ·{' '}
                    {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
                      new Date(item.updatedAt),
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {list.hasNextPage && (
            <button
              type="button"
              className="btn"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {t('notifications.loadMore')}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
