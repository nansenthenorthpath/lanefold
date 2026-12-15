import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, unwrap, unwrapEmpty } from '../api/client';
import { ApiError } from '../api/errors';
import { refreshCards } from '../board/apply-event';
import type { BoardDetail, Card } from '../board/board-cache';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';

interface Related {
  id: string;
  title: string;
  columnName: string | null;
  done: boolean;
  archived: boolean;
}

interface Props {
  board: BoardDetail;
  card: Card;
  canEdit: boolean;
}

export function DependenciesTab({ board, card, canEdit }: Props) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const deps = useQuery({
    queryKey: ['card-deps', card.id],
    queryFn: () => unwrap(api.GET('/api/cards/{id}/dependencies', { params: { path: { id: card.id } } })),
  });

  const changed = (ids: string[]) => {
    refreshCards(client, board.id, ids);
    void client.invalidateQueries({ queryKey: ['card-activity'] });
  };
  const failed = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'DEPENDENCY_CYCLE') {
      const path = (error.details as { path: { title: string }[] }).path.map((item) => `«${item.title}»`).join(' → ');
      toast.show(t('deps.cycle', { path }), 'error');
    } else
      toast.show(error instanceof ApiError && error.status === 0 ? t('error.network') : t('error.generic'), 'error');
  };

  const add = useMutation({
    mutationFn: ({ blockerId, blockedId }: { blockerId: string; blockedId: string }) =>
      unwrap(api.POST('/api/cards/{id}/blocks', { params: { path: { id: blockerId } }, body: { blockedId } })),
    onSuccess: (_result, { blockerId, blockedId }) => changed([blockerId, blockedId]),
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: ({ blockerId, blockedId }: { blockerId: string; blockedId: string }) =>
      unwrapEmpty(api.DELETE('/api/cards/{id}/blocks/{blockedId}', { params: { path: { id: blockerId, blockedId } } })),
    onSuccess: (_result, { blockerId, blockedId }) => changed([blockerId, blockedId]),
    onError: failed,
  });

  const list = (title: string, items: Related[], unlink: (item: Related) => void) => (
    <section>
      <h3>{title}</h3>
      {items.length === 0 ? (
        <p className="column__note">{t('deps.none')}</p>
      ) : (
        <ul className="deps__list">
          {items.map((item) => (
            <li key={item.id} className="deps__item">
              {item.done && <CheckCircle2 size={16} aria-label={t('deps.done')} />}
              <span className="deps__title">{item.title}</span>
              {item.archived && <span className="badge badge--muted">{t('deps.archived')}</span>}
              {item.columnName && <span className="badge">{item.columnName}</span>}
              {canEdit && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('deps.remove', { title: item.title })}
                  onClick={() => unlink(item)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="deps">
      {deps.isPending && <p className="column__note">{t('common.loading')}</p>}
      {deps.isError && (
        <button type="button" className="btn" onClick={() => void deps.refetch()}>
          {t('common.retry')}
        </button>
      )}
      {deps.data && (
        <>
          {list(t('deps.blockedBy'), deps.data.blockedBy, (item) =>
            remove.mutate({ blockerId: item.id, blockedId: card.id }),
          )}
          {canEdit && (
            <CardPicker
              boardId={board.id}
              exclude={card.id}
              label={t('deps.addBlocker')}
              onPick={(id) => add.mutate({ blockerId: id, blockedId: card.id })}
            />
          )}
          {list(t('deps.blocks'), deps.data.blocks, (item) =>
            remove.mutate({ blockerId: card.id, blockedId: item.id }),
          )}
          {canEdit && (
            <CardPicker
              boardId={board.id}
              exclude={card.id}
              label={t('deps.addBlocked')}
              onPick={(id) => add.mutate({ blockerId: card.id, blockedId: id })}
            />
          )}
        </>
      )}
    </div>
  );
}

function CardPicker({
  boardId,
  exclude,
  label,
  onPick,
}: {
  boardId: string;
  exclude: string;
  label: string;
  onPick: (id: string) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(text.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [text]);

  const results = useQuery({
    queryKey: ['picker', boardId, debounced],
    enabled: open && debounced.length >= 2,
    queryFn: () =>
      unwrap(
        api.GET('/api/boards/{boardId}/cards/search', {
          params: { path: { boardId }, query: { q: debounced, limit: '8' } as never },
        }),
      ),
  });
  const items = (results.data?.items ?? []).filter((item) => item.card.id !== exclude);

  return (
    <div className="picker">
      <label className="field">
        <span>{label}</span>
        <input
          className="input"
          value={text}
          placeholder={t('deps.search')}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
        />
      </label>
      {open && debounced.length >= 2 && (
        <ul className="picker__list">
          {results.isSuccess && items.length === 0 && <li className="column__note">{t('deps.noResults')}</li>}
          {items.map((item) => (
            <li key={item.card.id}>
              <button
                type="button"
                className="picker__option"
                onClick={() => {
                  onPick(item.card.id);
                  setText('');
                  setOpen(false);
                }}
              >
                <span>{item.card.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
