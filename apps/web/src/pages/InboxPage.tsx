import { CheckCheck } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Skeleton } from '../components/Skeleton';
import { ErrorState } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';
import { useDescribe } from '../notifications/describe';
import {
  useMarkAllRead,
  useMarkRead,
  useNotificationList,
  useUnreadCount,
  type NotificationItem,
} from '../notifications/use-notifications';
import { Avatar } from '../ui/Avatar';
import { usePageTitle } from '../ui/hooks';
import { RelativeTime } from '../ui/RelativeTime';

function dayKey(value: string): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function InboxPage() {
  const { t, locale } = useI18n();
  usePageTitle(t('nav.inbox'));
  const navigate = useNavigate();
  const describe = useDescribe();
  const list = useNotificationList(true);
  const unread = useUnreadCount().data ?? 0;
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const items = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  const groups = useMemo(() => {
    const result: { key: string; label: string; items: NotificationItem[] }[] = [];
    const today = dayKey(new Date().toISOString());
    const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
    for (const item of items) {
      const key = dayKey(item.updatedAt);
      let group = result[result.length - 1];
      if (!group || group.key !== key) {
        const label =
          key === today
            ? t('inbox.today')
            : key === yesterday
              ? t('inbox.yesterday')
              : new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(
                  new Date(item.updatedAt),
                );
        group = { key, label, items: [] };
        result.push(group);
      }
      group.items.push(item);
    }
    return result;
  }, [items, locale, t]);

  const open = (item: NotificationItem) => {
    if (!item.read) markRead.mutate(item.id);
    if (item.cardId) navigate(`/boards/${item.boardId}?card=${item.cardId}`);
    else if (item.kind === 'SYSTEM') navigate(`/boards/${item.boardId}`);
  };

  return (
    <div className="screen">
      <h1 className="visually-hidden">{t('nav.inbox')}</h1>
      <div className="screen__bar">
        <span className="screen__stat num">
          {unread > 0 ? t('inbox.unread', { count: unread }) : t('inbox.caughtUp')}
        </span>
        <button
          type="button"
          className="btn btn--sm"
          disabled={unread === 0 || markAll.isPending}
          onClick={() => markAll.mutate()}
        >
          <CheckCheck size={14} aria-hidden="true" />
          {t('notifications.readAll')}
        </button>
      </div>
      <div className="screen__body">
        {list.isPending && (
          <div role="status" aria-label={t('common.loading')} className="rows">
            {[0, 1, 2, 3, 4].map((index) => (
              <div key={index} className="row row--skeleton">
                <Skeleton width={24} height={24} />
                <Skeleton width={`${50 + index * 8}%`} />
              </div>
            ))}
          </div>
        )}
        {list.isError && (
          <ErrorState title={t('notifications.error')} error={list.error} onRetry={() => void list.refetch()} />
        )}
        {list.isSuccess && items.length === 0 && (
          <div className="empty">
            <p className="empty__title">{t('inbox.empty.title')}</p>
            <p className="empty__body">{t('inbox.empty.body')}</p>
          </div>
        )}
        {groups.map((group) => (
          <section key={group.key} aria-label={group.label}>
            <h2 className="group-label group-label--sticky">{group.label}</h2>
            <ul className="rows">
              {group.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`row row--notice${item.read ? '' : ' is-unread'}`}
                    onClick={() => open(item)}
                  >
                    <span
                      className="row__dot"
                      aria-label={item.read ? undefined : t('inbox.unreadMark')}
                      role={item.read ? undefined : 'img'}
                    />
                    <Avatar name={item.actorName ?? '·'} seed={item.id} size={24} />
                    <span className="row__main">
                      <span className="row__text">{describe(item)}</span>
                      {item.kind === 'MENTION' && typeof item.summary.excerpt === 'string' && (
                        <span className="row__excerpt">{item.summary.excerpt}</span>
                      )}
                    </span>
                    <span className="row__meta">{item.boardName}</span>
                    <span className="row__meta num">
                      <RelativeTime value={item.updatedAt} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {list.hasNextPage && (
          <button
            type="button"
            className="btn btn--quiet"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {t('notifications.loadMore')}
          </button>
        )}
      </div>
    </div>
  );
}
