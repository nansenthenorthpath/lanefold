import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api, unwrap } from '../api/client';
import { Dialog } from '../components/Dialog';
import { useI18n } from '../i18n/i18n';
import { reasonKey } from './reasons';
import { refreshAfterBulk, useBulkJob } from './use-bulk';

export function BulkReportDialog({
  boardId,
  jobId,
  onClose,
}: {
  boardId: string;
  jobId: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const job = useBulkJob(jobId);
  const finished = job.data?.status === 'COMPLETED' || job.data?.status === 'FAILED';
  const skipped = useInfiniteQuery({
    queryKey: ['bulk-skipped', jobId],
    enabled: !!jobId && finished && (job.data?.skipped ?? 0) > 0,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/bulk-jobs/{id}/skipped', {
          params: {
            path: { id: jobId as string },
            query: { limit: '50', ...(pageParam ? { cursor: pageParam } : {}) },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  useEffect(() => {
    if (finished) refreshAfterBulk(client, boardId);
  }, [finished, client, boardId]);

  const items = skipped.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Dialog open={!!jobId} title={t('bulk.report.title')} onClose={onClose}>
      {job.isPending && <p className="column__note">{t('common.loading')}</p>}
      {job.data && (
        <div className="report">
          {!finished && (
            <p role="status">
              <progress max={Math.max(job.data.total, 1)} value={job.data.processed} /> {job.data.processed} /{' '}
              {job.data.total}
            </p>
          )}
          {job.data.status === 'FAILED' && <p role="alert">{t('bulk.report.failed')}</p>}
          <p className="report__summary">
            {t('bulk.report.summary', { changed: job.data.changed, skipped: job.data.skipped })}
          </p>
          {items.length > 0 && (
            <>
              <h3>{t('bulk.report.skipped')}</h3>
              <ul className="report__list">
                {items.map((item) => (
                  <li key={item.cardId}>
                    <strong>{item.title ?? item.cardId}</strong>
                    <span>{t(reasonKey(item.reason))}</span>
                  </li>
                ))}
              </ul>
              {skipped.hasNextPage && (
                <button
                  type="button"
                  className="btn"
                  disabled={skipped.isFetchingNextPage}
                  onClick={() => void skipped.fetchNextPage()}
                >
                  {t('comments.loadMore')}
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div className="dialog__actions">
        <button type="button" className="btn btn--primary" onClick={onClose}>
          {t('card.close')}
        </button>
      </div>
    </Dialog>
  );
}
