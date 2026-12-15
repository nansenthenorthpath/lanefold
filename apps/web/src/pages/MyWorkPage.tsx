import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, unwrap } from '../api/client';
import { Skeleton } from '../components/Skeleton';
import { ErrorState } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';
import { usePageTitle } from '../ui/hooks';
import { useDateFormat } from '../ui/RelativeTime';
import { boardColor } from '../ui/Avatar';

const BUCKETS = ['overdue', 'soon', 'later', 'none'] as const;

export function MyWorkPage() {
  const { t } = useI18n();
  usePageTitle(t('nav.myWork'));
  const date = useDateFormat();
  const work = useQuery({ queryKey: ['my-work'], queryFn: () => unwrap(api.GET('/api/my-work')), staleTime: 15_000 });
  const items = work.data ?? [];

  return (
    <div className="screen">
      <h1 className="visually-hidden">{t('nav.myWork')}</h1>
      <div className="screen__bar">
        <span className="screen__stat num">{work.isSuccess ? t('myWork.count', { count: items.length }) : ''}</span>
      </div>
      <div className="screen__body">
        {work.isPending && (
          <div role="status" aria-label={t('common.loading')} className="rows">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div key={index} className="row row--skeleton">
                <Skeleton width={`${40 + ((index * 13) % 45)}%`} />
              </div>
            ))}
          </div>
        )}
        {work.isError && (
          <ErrorState title={t('myWork.error')} error={work.error} onRetry={() => void work.refetch()} />
        )}
        {work.isSuccess && items.length === 0 && (
          <div className="empty">
            <p className="empty__title">{t('myWork.empty.title')}</p>
            <p className="empty__body">{t('myWork.empty.body')}</p>
            <Link className="btn" to="/">
              {t('myWork.empty.action')}
            </Link>
          </div>
        )}
        {BUCKETS.map((bucket) => {
          const rows = items.filter((item) => item.bucket === bucket);
          if (rows.length === 0) return null;
          return (
            <section key={bucket} aria-label={t(`myWork.${bucket}`)}>
              <h2 className="group-label group-label--sticky">
                {t(`myWork.${bucket}`)} <span className="num">{rows.length}</span>
              </h2>
              <ul className="rows">
                {rows.map((item) => (
                  <li key={item.id}>
                    <Link to={`/boards/${item.boardId}?card=${item.id}`} className="row">
                      <span
                        className={`prio prio--${item.priority.toLowerCase()}`}
                        title={t(`priority.${item.priority}` as 'priority.LOW')}
                        role="img"
                        aria-label={t(`priority.${item.priority}` as 'priority.LOW')}
                      />
                      <span className="row__main">
                        <span className="row__text">{item.title}</span>
                      </span>
                      <span className="row__meta">
                        <span
                          className="tree-dot"
                          style={{ background: boardColor(item.boardId) }}
                          aria-hidden="true"
                        />{' '}
                        {item.boardName} · {item.columnName}
                      </span>
                      {item.deadline && (
                        <span className={`row__meta num${bucket === 'overdue' ? ' is-late' : ''}`}>
                          {date.day(new Date(item.deadline))}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
