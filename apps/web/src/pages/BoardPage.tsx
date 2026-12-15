import { useQuery } from '@tanstack/react-query';
import { Columns3 } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { api, unwrap } from '../api/client';
import { ApiError } from '../api/errors';
import { Skeleton } from '../components/Skeleton';
import { ErrorState, State } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';
import { ForbiddenPage } from './ForbiddenPage';
import { NotFoundPage } from './NotFoundPage';

export function BoardPage() {
  const { t } = useI18n();
  const { boardId = '' } = useParams();
  const board = useQuery({
    queryKey: ['board', boardId],
    queryFn: () => unwrap(api.GET('/api/boards/{boardId}', { params: { path: { boardId } } })),
    retry: (count, error) => !(error instanceof ApiError && [403, 404].includes(error.status)) && count < 2,
  });

  if (board.error instanceof ApiError && board.error.status === 403) return <ForbiddenPage />;
  if (board.error instanceof ApiError && board.error.status === 404) return <NotFoundPage />;
  if (board.isError)
    return <ErrorState title={t('board.error.title')} error={board.error} onRetry={() => void board.refetch()} />;

  if (board.isPending) {
    return (
      <div className="columns" role="status" aria-label={t('common.loading')}>
        {[0, 1, 2].map((index) => (
          <div key={index} className="column">
            <Skeleton width="50%" height={18} />
            <div style={{ height: 12 }} />
            <Skeleton height={64} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{board.data.name}</h1>
          <p>{t('board.columns', { count: board.data.columns.length })}</p>
        </div>
      </div>
      {board.data.columns.length === 0 ? (
        <State icon={Columns3} title={t('board.noColumns.title')} body={t('board.noColumns.body')} />
      ) : (
        <div className="columns">
          {board.data.columns.map((column) => (
            <section key={column.id} className="column" aria-label={column.name}>
              <div className="column__head">
                <span>{column.name}</span>
                <span className="column__count">
                  {column.wipLimit === null ? column.cardCount : `${column.cardCount} / ${column.wipLimit}`}
                </span>
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
