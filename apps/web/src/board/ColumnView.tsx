import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Lock, Plus, Settings2 } from 'lucide-react';
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { useI18n } from '../i18n/i18n';
import { flatten, isFull, type BoardDetail, type Card, type Column } from './board-cache';
import { CardTile } from './CardTile';
import { BODY_PADDING, ITEM_SIZE } from './constants';
import { useCreateCard } from './use-board-mutations';
import { useColumnCards } from './use-board-data';

export interface ColumnRegistry {
  register: (
    columnId: string,
    entry: { element: HTMLElement; items: () => Card[]; hasMore: () => boolean } | null,
  ) => void;
}

interface Props {
  column: Column;
  board: BoardDetail;
  canEdit: boolean;
  registry: ColumnRegistry;
  insertIndex: number | null;
  blocked: boolean;
  onEdit: (column: Column) => void;
  onOpenCard: (card: Card) => void;
}

export function ColumnView({ column, board, canEdit, registry, insertIndex, blocked, onEdit, onOpenCard }: Props) {
  const { t } = useI18n();
  const sortable = useSortable({ id: `col:${column.id}`, data: { type: 'column', column }, disabled: !canEdit });
  const query = useColumnCards(column.id);
  const items = flatten(query.data);
  const bodyRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef(items);
  const moreRef = useRef(false);
  itemsRef.current = items;
  moreRef.current = query.hasNextPage;

  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => bodyRef.current,
    estimateSize: () => ITEM_SIZE,
    overscan: 8,
    paddingStart: BODY_PADDING,
    paddingEnd: BODY_PADDING,
  });

  useEffect(() => {
    const element = bodyRef.current;
    if (!element) return;
    registry.register(column.id, { element, items: () => itemsRef.current, hasMore: () => moreRef.current });
    return () => registry.register(column.id, null);
  }, [column.id, registry]);

  const rows = virtual.getVirtualItems();
  const lastVisible = rows.at(-1)?.index ?? 0;
  useEffect(() => {
    if (query.hasNextPage && !query.isFetchingNextPage && lastVisible >= items.length - 25) void query.fetchNextPage();
  }, [lastVisible, items.length, query]);

  const full = isFull(column);
  const limited = column.wipLimit !== null;
  const near = limited && !full && column.cardCount >= (column.wipLimit as number) * 0.8;

  return (
    <section
      ref={sortable.setNodeRef}
      className={`column${blocked ? ' column--blocked' : ''}${sortable.isDragging ? ' column--dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }}
      aria-label={column.name}
    >
      <header className="column__head">
        <div
          className="column__grab"
          {...(canEdit ? { ...sortable.attributes, ...sortable.listeners } : {})}
          aria-label={canEdit ? t('board.dragColumn', { column: column.name }) : undefined}
        >
          <h2 className="column__name">{column.name}</h2>
          <span
            className={`wip num${full ? ' wip--full' : ''}${near ? ' wip--near' : ''}`}
            aria-label={
              limited
                ? `${t('board.wipUsage', { count: column.cardCount, limit: column.wipLimit as number })}`
                : undefined
            }
          >
            {limited ? `${column.cardCount} / ${column.wipLimit}` : column.cardCount}
          </span>
        </div>
        {canEdit && (
          <button
            type="button"
            className="icon-btn icon-btn--sm column__edit"
            aria-label={`${t('board.editColumn')}: ${column.name}`}
            onClick={() => onEdit(column)}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <Settings2 size={14} aria-hidden="true" />
          </button>
        )}
        {limited && (
          <span className="meter" aria-hidden="true">
            <span
              className={`meter__fill${full ? ' is-full' : near ? ' is-near' : ''}`}
              style={{ width: `${Math.min(100, (column.cardCount / (column.wipLimit as number)) * 100)}%` }}
            />
          </span>
        )}
      </header>

      <div ref={bodyRef} className="column__body">
        {query.isPending && <div className="column__note">{t('common.loading')}</div>}
        {query.isError && (
          <button type="button" className="btn" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </button>
        )}
        {query.isSuccess && items.length === 0 && <div className="column__note">{t('board.emptyColumn')}</div>}
        <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
          {rows.map((row) => {
            const card = items[row.index];
            if (!card) return null;
            return (
              <div key={card.id} className="column__row" style={{ transform: `translateY(${row.start}px)` }}>
                <CardTile card={card} board={board} draggable={canEdit} onOpen={onOpenCard} />
              </div>
            );
          })}
          {insertIndex !== null && (
            <div className="insert-line" style={{ top: BODY_PADDING + insertIndex * ITEM_SIZE - 5 }} />
          )}
        </div>
        {blocked && (
          <div className="column__blocked" aria-hidden="true">
            <Lock size={20} />
            <span>{t('board.full')}</span>
          </div>
        )}
      </div>

      {canEdit && <AddCard column={column} board={board} />}
    </section>
  );
}

function AddCard({ column, board }: { column: Column; board: BoardDetail }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const create = useCreateCard(board.id, board.columns);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    create.mutate({ title: trimmed, columnId: column.id }, { onSuccess: () => setTitle('') });
  };

  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const lines = event.clipboardData
      .getData('text')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length < 2) return;
    event.preventDefault();
    for (const line of lines) create.mutate({ title: line.slice(0, 300), columnId: column.id });
  };

  if (!open) {
    return (
      <button type="button" className="column__add" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden="true" />
        <span>{t('board.addCard')}</span>
      </button>
    );
  }
  return (
    <form className="column__form" onSubmit={submit}>
      <label className="visually-hidden" htmlFor={`new-${column.id}`}>
        {t('board.cardTitle')}
      </label>
      <input
        id={`new-${column.id}`}
        className="input"
        value={title}
        maxLength={300}
        placeholder={t('board.cardTitlePlaceholder')}
        autoFocus
        onChange={(event) => setTitle(event.target.value)}
        onPaste={paste}
        onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
      />
      <p className="column__form-hint">{t('board.quickAddHint')}</p>
    </form>
  );
}
