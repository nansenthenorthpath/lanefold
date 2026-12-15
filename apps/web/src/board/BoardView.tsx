import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useToast } from '../components/Toast';
import { CardPanel } from '../card/CardPanel';
import { BulkBar } from '../bulk/BulkBar';
import { BulkReportDialog } from '../bulk/BulkReportDialog';
import { refreshAfterBulk, useBulkJob } from '../bulk/use-bulk';
import { FacetPanel } from '../search/FacetPanel';
import { ResultsView } from '../search/ResultsView';
import { apiQuery, clearFilters, isFiltering, parseState, toParams, type SearchState } from '../search/search-state';
import { useSearch } from '../search/use-search';
import { download } from '../imports/use-imports';
import { useI18n } from '../i18n/i18n';
import { usePageTitle } from '../ui/hooks';
import { visitBoard } from '../nav/pins';
import { afterIdFor, dropIndex, flatten, isFull, type BoardDetail, type Card, type Column } from './board-cache';
import { BoardToolbar } from './BoardToolbar';
import { CardTile } from './CardTile';
import { NewCardDialog } from './NewCardDialog';
import { ColumnDialog } from './ColumnDialog';
import { ColumnView, type ColumnRegistry } from './ColumnView';
import { BODY_PADDING, ITEM_SIZE } from './constants';
import { EventGate } from './event-gate';
import { boardKeyboardCoordinates } from './keyboard-coordinates';
import { useMoveCard, useReorderColumn } from './use-board-mutations';
import { useBoardSocket } from './use-board-socket';

interface Hover {
  columnId: string;
  index: number;
}

type Active = { type: 'card'; card: Card } | { type: 'column'; column: Column };

export function BoardView({ board }: { board: BoardDetail }) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const client = useQueryClient();
  const canEdit = board.role !== 'VIEWER';
  const gate = useMemo(() => new EventGate(), []);
  useEffect(() => visitBoard(board.id), [board.id]);
  const [params, setParams] = useSearchParams();
  const searchState = useMemo(() => parseState(params), [params]);
  const cardId = params.get('card');
  const updateSearch = useCallback(
    (next: SearchState) => {
      const target = toParams(next);
      const open = new URLSearchParams(window.location.search).get('card');
      if (open) target.set('card', open);
      setParams(target, { replace: true });
    },
    [setParams],
  );
  const openCard = useCallback(
    (card: Card) => {
      const target = new URLSearchParams(window.location.search);
      target.set('card', card.id);
      setParams(target);
    },
    [setParams],
  );
  const openReport = useCallback(
    (jobId: string | null) => {
      const target = new URLSearchParams(window.location.search);
      if (jobId) target.set('bulk', jobId);
      else target.delete('bulk');
      setParams(target, { replace: true });
    },
    [setParams],
  );
  const closeCard = useCallback(() => {
    const target = new URLSearchParams(window.location.search);
    target.delete('card');
    setParams(target, { replace: true });
  }, [setParams]);
  const filtering = isFiltering(searchState);
  const listMode = searchState.view === 'list' || filtering;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [byFilter, setByFilter] = useState(false);
  const [background, setBackground] = useState<string | null>(null);
  const bulkParam = params.get('bulk');
  const filterKey = JSON.stringify(apiQuery(searchState));
  useEffect(() => {
    setSelected(new Set());
    setByFilter(false);
  }, [filterKey]);
  const search = useSearch(board.id, searchState, listMode || filtersOpen);
  const [active, setActive] = useState<Active | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [dialog, setDialog] = useState<{ column: Column | null } | null>(null);
  const [newCard, setNewCard] = useState(false);
  usePageTitle(board.name);

  useEffect(() => {
    if (!canEdit) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || event.key.toLowerCase() !== 'c') return;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setNewCard(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canEdit]);
  const entries = useRef(new Map<string, { element: HTMLElement; items: () => Card[]; hasMore: () => boolean }>());

  const registry = useMemo<ColumnRegistry>(
    () => ({
      register: (columnId, entry) => {
        if (entry) entries.current.set(columnId, entry);
        else entries.current.delete(columnId);
      },
    }),
    [],
  );

  const onRevoked = useCallback(() => {
    toast.show(t('board.revoked'), 'error');
    client.removeQueries({ queryKey: ['board', board.id] });
    navigate('/', { replace: true });
  }, [board.id, client, navigate, t, toast]);
  useBoardSocket(board.id, gate, onRevoked);

  const move = useMoveCard(board.id, board.columns, () => gate.release());
  const reorder = useReorderColumn(board.id);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: boardKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );

  const locate = useCallback((event: DragMoveEvent | DragEndEvent): Hover | null => {
    const rect = event.active.rect.current.translated;
    if (!rect) return null;
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    for (const [columnId, entry] of entries.current) {
      const box = entry.element.getBoundingClientRect();
      if (centerX < box.left || centerX > box.right) continue;
      const offset = centerY - box.top + entry.element.scrollTop - BODY_PADDING;
      return { columnId, index: dropIndex(offset, ITEM_SIZE, entry.items().length) };
    }
    return null;
  }, []);

  const columnName = (columnId: string | null) => board.columns.find((item) => item.id === columnId)?.name ?? '';

  const blockedFor = (columnId: string): boolean => {
    if (active?.type !== 'card') return false;
    const column = board.columns.find((item) => item.id === columnId);
    return !!column && column.id !== active.card.columnId && isFull(column);
  };

  const placeOf = (card: Card, target: Hover) => {
    const column = board.columns.find((item) => item.id === target.columnId);
    const items = entries.current.get(target.columnId)?.items() ?? [];
    const siblings = items.filter((item) => item.id !== card.id).length;
    const current = items.findIndex((item) => item.id === card.id);
    const insert = current !== -1 && current < target.index ? target.index - 1 : target.index;
    return {
      column: column?.name ?? '',
      position: Math.min(insert, siblings) + 1,
      total: siblings + 1,
    };
  };

  const onDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as Active | undefined;
    if (!data) return;
    gate.hold();
    setActive(data);
    if (data.type === 'column') {
      setAnnouncement(t('dnd.columnPicked', { column: data.column.name }));
      return;
    }
    const home = entries.current.get(data.card.columnId as string)?.items() ?? [];
    const origin = {
      columnId: data.card.columnId as string,
      index: Math.max(
        0,
        home.findIndex((item) => item.id === data.card.id),
      ),
    };
    setAnnouncement(t('dnd.pickedUp', { title: data.card.title, ...placeOf(data.card, origin) }));
  };

  const onDragMove = (event: DragMoveEvent) => {
    if (active?.type !== 'card') return;
    const next = locate(event);
    const changed = hover?.columnId !== next?.columnId || hover?.index !== next?.index;
    setHover((current) => (current?.columnId === next?.columnId && current?.index === next?.index ? current : next));
    if (changed && next) {
      setAnnouncement(
        blockedFor(next.columnId)
          ? t('dnd.blocked', { column: columnName(next.columnId) })
          : t('dnd.over', { title: active.card.title, ...placeOf(active.card, next) }),
      );
    }
  };

  const finish = () => {
    setActive(null);
    setHover(null);
  };

  const onDragEnd = (event: DragEndEvent) => {
    const data = event.active.data.current as Active | undefined;
    if (data?.type === 'column') {
      const overId = event.over?.id;
      finish();
      gate.release();
      setAnnouncement(t('dnd.columnDropped', { column: data.column.name }));
      if (typeof overId !== 'string' || overId === event.active.id) return;
      const ids = board.columns.map((column) => `col:${column.id}`);
      const from = ids.indexOf(String(event.active.id));
      const to = ids.indexOf(overId);
      if (from === -1 || to === -1) return;
      const without = board.columns.filter((column) => `col:${column.id}` !== event.active.id);
      const after = to > from ? without[to - 1] : without[to - 1];
      reorder.mutate({ columnId: data.column.id, afterId: after?.id ?? null });
      return;
    }
    if (data?.type !== 'card') {
      finish();
      gate.release();
      return;
    }

    const target = locate(event);
    finish();
    const card = data.card;
    const column = target ? board.columns.find((item) => item.id === target.columnId) : undefined;
    if (!target || !column || (column.id !== card.columnId && isFull(column))) {
      gate.release();
      if (target && column && isFull(column)) {
        toast.show(t('toast.wipFull', { column: column.name }), 'error');
        setAnnouncement(t('dnd.rejected', { title: card.title, column: column.name }));
      } else {
        setAnnouncement(t('dnd.cancelled', { title: card.title, column: columnName(card.columnId) }));
      }
      return;
    }

    const entry = entries.current.get(target.columnId);
    const siblings = flatten({
      pages: [{ items: entry?.items() ?? [], nextCursor: null }],
      pageParams: [undefined],
    }).filter((item) => item.id !== card.id);
    const current = (entry?.items() ?? []).findIndex((item) => item.id === card.id);
    const insert =
      column.id === card.columnId && current !== -1 && current < target.index ? target.index - 1 : target.index;
    const atEnd = insert >= siblings.length && !entry?.hasMore();
    const afterId = atEnd ? undefined : afterIdFor(siblings, insert);
    const unchanged = column.id === card.columnId && current === insert;
    if (unchanged) {
      gate.release();
      setAnnouncement(t('dnd.cancelled', { title: card.title, column: columnName(card.columnId) }));
      return;
    }
    setAnnouncement(t('dnd.dropped', { title: card.title, ...placeOf(card, target) }));
    move.mutate({ card, toColumnId: column.id, afterId });
  };

  const onDragCancel = () => {
    if (active?.type === 'card') {
      setAnnouncement(t('dnd.cancelled', { title: active.card.title, column: columnName(active.card.columnId) }));
    }
    finish();
    gate.release();
  };

  return (
    <div className="board-screen" data-inspector={cardId ? 'open' : 'closed'}>
      <h1 className="visually-hidden">{board.name}</h1>
      <div
        className="visually-hidden"
        role="status"
        aria-live="assertive"
        aria-atomic="true"
        data-testid="drag-announcer"
      >
        {announcement}
      </div>
      <BoardToolbar
        board={board}
        state={searchState}
        effectiveView={listMode ? 'list' : 'board'}
        filtersOpen={filtersOpen}
        canEdit={canEdit}
        onFiltersToggle={() => setFiltersOpen((open) => !open)}
        onChange={(next) => updateSearch(next.view === 'board' && filtering ? clearFilters(next) : next)}
        onAddColumn={() => setDialog({ column: null })}
        onNewCard={() => setNewCard(true)}
        onExport={() => {
          const query = toParams(searchState);
          query.delete('view');
          query.delete('card');
          void download(
            `/api/boards/${board.id}/export.csv${query.size > 0 ? `?${query.toString()}` : ''}`,
            'cards.csv',
          ).catch(() => toast.show(t('error.generic'), 'error'));
        }}
      />

      <div className={`board-layout${filtersOpen ? ' board-layout--facets' : ''}`}>
        {filtersOpen && (
          <FacetPanel
            board={board}
            state={searchState}
            facets={search.data?.pages[0]?.facets}
            onChange={updateSearch}
          />
        )}
        <div className="board-main">
          {listMode && (
            <>
              {(selected.size > 0 || byFilter) && (
                <BulkBar
                  board={board}
                  count={byFilter ? (search.data?.pages[0]?.total ?? 0) : selected.size}
                  selection={byFilter ? { filter: apiQuery(searchState) } : { ids: [...selected] }}
                  byFilter={byFilter}
                  onClear={() => {
                    setSelected(new Set());
                    setByFilter(false);
                  }}
                  onDone={(job) => {
                    setSelected(new Set());
                    setByFilter(false);
                    if (job.background) setBackground(job.id);
                    else openReport(job.id);
                  }}
                />
              )}
              {background && (
                <BulkBanner
                  boardId={board.id}
                  jobId={background}
                  onReport={() => openReport(background)}
                  onDismiss={() => setBackground(null)}
                />
              )}
              <ResultsView
                board={board}
                state={searchState}
                search={search}
                onChange={updateSearch}
                onOpenCard={openCard}
                canSelect={canEdit}
                selected={selected}
                byFilter={byFilter}
                onToggle={(id) =>
                  setSelected((current) => {
                    const next = new Set(current);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
                onToggleLoaded={(ids, on) =>
                  setSelected((current) =>
                    on ? new Set([...current, ...ids]) : new Set([...current].filter((id) => !ids.includes(id))),
                  )
                }
                onSelectAllByFilter={() => setByFilter(true)}
              />
            </>
          )}
          {!listMode && (
            <DndContext
              sensors={sensors}
              accessibility={{
                screenReaderInstructions: { draggable: t('dnd.instructions') },
                announcements: {
                  onDragStart: () => undefined,
                  onDragOver: () => undefined,
                  onDragEnd: () => undefined,
                  onDragCancel: () => undefined,
                },
              }}
              collisionDetection={closestCenter}
              onDragStart={onDragStart}
              onDragMove={onDragMove}
              onDragEnd={onDragEnd}
              onDragCancel={onDragCancel}
            >
              <SortableContext
                items={board.columns.map((column) => `col:${column.id}`)}
                strategy={horizontalListSortingStrategy}
              >
                <div className="columns">
                  {board.columns.map((column) => (
                    <ColumnView
                      key={column.id}
                      column={column}
                      board={board}
                      canEdit={canEdit}
                      registry={registry}
                      insertIndex={hover?.columnId === column.id && !blockedFor(column.id) ? hover.index : null}
                      blocked={blockedFor(column.id)}
                      onEdit={(target) => setDialog({ column: target })}
                      onOpenCard={openCard}
                    />
                  ))}
                </div>
              </SortableContext>
              <DragOverlay dropAnimation={null}>
                {active?.type === 'card' ? (
                  <CardTile card={active.card} board={board} draggable={false} overlay />
                ) : null}
              </DragOverlay>
            </DndContext>
          )}
        </div>
      </div>

      <NewCardDialog board={board} open={newCard} onClose={() => setNewCard(false)} />
      <BulkReportDialog boardId={board.id} jobId={bulkParam} onClose={() => openReport(null)} />
      {cardId && <CardPanel board={board} cardId={cardId} onClose={closeCard} />}
      <ColumnDialog
        boardId={board.id}
        columns={board.columns}
        open={dialog !== null}
        column={dialog?.column ?? null}
        isOwner={board.role === 'OWNER'}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}

function BulkBanner({
  boardId,
  jobId,
  onReport,
  onDismiss,
}: {
  boardId: string;
  jobId: string;
  onReport: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const job = useBulkJob(jobId);
  const finished = job.data?.status === 'COMPLETED' || job.data?.status === 'FAILED';
  useEffect(() => {
    if (finished) refreshAfterBulk(client, boardId);
  }, [finished, client, boardId]);
  if (!job.data) return null;
  return (
    <div className="bulkbanner" role="status">
      {finished ? (
        <span>{t('bulk.report.summary', { changed: job.data.changed, skipped: job.data.skipped })}</span>
      ) : (
        <>
          <progress max={Math.max(job.data.total, 1)} value={job.data.processed} aria-label={t('bulk.progress')} />
          <span>{t('bulk.progressText', { done: job.data.processed, total: job.data.total })}</span>
        </>
      )}
      <button type="button" className="link-btn" onClick={onReport}>
        {t('bulk.viewReport')}
      </button>
      {finished && (
        <button type="button" className="link-btn" onClick={onDismiss}>
          {t('bulk.dismiss')}
        </button>
      )}
    </div>
  );
}
