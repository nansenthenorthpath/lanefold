import { Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { FirstBoard } from '../components/FirstBoard';
import { NewBoardDialog } from '../components/NewBoardDialog';
import { Skeleton } from '../components/Skeleton';
import { ErrorState } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';
import { togglePin, usePinned } from '../nav/pins';
import { useBoards } from '../nav/use-boards';
import { boardColor } from '../ui/Avatar';
import { usePageTitle } from '../ui/hooks';
import { RelativeTime } from '../ui/RelativeTime';

export function roleLabelKey(role: string) {
  return role === 'OWNER' ? 'common.owner' : role === 'EDITOR' ? 'common.editor' : 'common.viewer';
}

export function BoardsPage() {
  const { t } = useI18n();
  usePageTitle(t('nav.boards'));
  const boards = useBoards();
  const pinned = usePinned();
  const [filter, setFilter] = useState('');
  const [creating, setCreating] = useState(false);
  useOutletContext();

  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const list = (boards.data ?? []).filter((board) => board.name.toLowerCase().includes(needle));
    return [...list].sort((a, b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)));
  }, [boards.data, filter, pinned]);

  const isFirstRun = boards.isSuccess && boards.data.length === 0;

  return (
    <div className="screen">
      <h1 className="visually-hidden">{t('nav.boards')}</h1>
      {!isFirstRun && (
        <div className="screen__bar">
          <div className="filter-field">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              className="filter-field__input"
              placeholder={t('boards.filter')}
              aria-label={t('boards.filter')}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </div>
          <span className="screen__stat num">
            {boards.isSuccess ? t('boards.count', { count: boards.data.length }) : ''}
          </span>
        </div>
      )}
      <div className="screen__body">
        {boards.isError && (
          <ErrorState title={t('boards.error.title')} error={boards.error} onRetry={() => void boards.refetch()} />
        )}
        {isFirstRun && <FirstBoard />}
        {!boards.isError && !isFirstRun && (
          <div
            className="bgrid"
            role={boards.isPending ? 'status' : undefined}
            aria-label={boards.isPending ? t('common.loading') : undefined}
          >
            <button type="button" className="bt bt--new" onClick={() => setCreating(true)}>
              <Plus size={18} aria-hidden="true" />
              <span>{t('boards.new')}</span>
            </button>
            {boards.isPending &&
              [0, 1, 2].map((index) => (
                <div key={index} className="bt bt--skeleton" aria-hidden="true">
                  <Skeleton width="55%" height={16} />
                  <Skeleton height={56} />
                  <Skeleton width="40%" />
                </div>
              ))}
            {shown.map((board) => {
              const isPinned = pinned.includes(board.id);
              return (
                <div key={board.id} className="bt">
                  <Link to={`/boards/${board.id}`} className="bt__link">
                    <span className="bt__head">
                      <span className="tree-dot" style={{ background: boardColor(board.id) }} aria-hidden="true" />
                      <span className="bt__name">{board.name}</span>
                      {board.wipAlert && (
                        <span className="wip-dot" role="img" aria-label={t('nav.wipAlert')} title={t('nav.wipAlert')} />
                      )}
                    </span>
                    <span className="bt__columns" aria-hidden="true">
                      {board.columns.map((column, index) => {
                        const full = column.wipLimit !== null && column.cardCount >= column.wipLimit;
                        const ratio = column.wipLimit
                          ? Math.min(1, column.cardCount / column.wipLimit)
                          : Math.min(1, column.cardCount / 40);
                        return (
                          <span
                            key={`${column.name}-${index}`}
                            className={`mini${column.isDone ? ' is-done' : ''}${full ? ' is-full' : ''}`}
                          >
                            <span className="mini__fill" style={{ height: `${Math.max(12, ratio * 100)}%` }} />
                          </span>
                        );
                      })}
                    </span>
                    <span className="bt__meta">
                      <span className="num">{t('board.cards', { count: board.cardCount })}</span>
                      <span>{t(roleLabelKey(board.role))}</span>
                      {board.lastActivityAt && <RelativeTime value={board.lastActivityAt} />}
                    </span>
                  </Link>
                  <button
                    type="button"
                    className={`bt__pin${isPinned ? ' is-pinned' : ''}`}
                    onClick={() => togglePin(board.id)}
                    aria-pressed={isPinned}
                    aria-label={
                      isPinned ? t('nav.unpinNamed', { name: board.name }) : t('nav.pinNamed', { name: board.name })
                    }
                  >
                    <PinGlyph filled={isPinned} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {boards.isSuccess && boards.data.length > 0 && shown.length === 0 && (
          <p className="empty__body">{t('boards.noMatch', { query: filter })}</p>
        )}
      </div>
      <NewBoardDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function PinGlyph({ filled }: { filled: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z" />
    </svg>
  );
}
