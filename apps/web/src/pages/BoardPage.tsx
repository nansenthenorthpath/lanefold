import { Columns3 } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { ApiError } from '../api/errors';
import { BoardView } from '../board/BoardView';
import { useBoardDetail } from '../board/use-board-data';
import { Skeleton } from '../components/Skeleton';
import { ErrorState, State } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';
import { ForbiddenPage } from './ForbiddenPage';
import { NotFoundPage } from './NotFoundPage';

export function BoardPage() {
  const { t } = useI18n();
  const { boardId = '' } = useParams();
  const board = useBoardDetail(boardId);

  if (board.error instanceof ApiError && board.error.status === 403) return <ForbiddenPage />;
  if (board.error instanceof ApiError && board.error.status === 404) return <NotFoundPage />;
  if (board.isError)
    return <ErrorState title={t('board.error.title')} error={board.error} onRetry={() => void board.refetch()} />;

  if (board.isPending) {
    return (
      <div className="columns" role="status" aria-label={t('common.loading')}>
        {[0, 1, 2].map((index) => (
          <div key={index} className="column">
            <div className="column__head">
              <Skeleton width="50%" height={18} />
            </div>
            <div className="column__body">
              <Skeleton height={88} />
              <div style={{ height: 8 }} />
              <Skeleton height={88} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (board.data.columns.length === 0 && board.data.role === 'VIEWER') {
    return <State icon={Columns3} title={t('board.noColumns.title')} body={t('board.noColumns.body')} />;
  }
  return <BoardView board={board.data} />;
}
