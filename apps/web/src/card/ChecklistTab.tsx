import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schemas } from '@lanefold/api-types';
import { GripVertical, Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, unwrap, unwrapEmpty } from '../api/client';
import { ApiError } from '../api/errors';
import { patchCard, type Card, type ColumnCards } from '../board/board-cache';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';

type Item = Schemas['ChecklistItemDto'];
type Checklist = Schemas['ChecklistDto'];

export function ChecklistTab({ card, canEdit }: { card: Card; canEdit: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const key = ['checklist', card.id];
  const list = useQuery({
    queryKey: key,
    queryFn: () => unwrap(api.GET('/api/cards/{id}/checklist', { params: { path: { id: card.id } } })),
  });
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const syncCounts = (items: Item[]) => {
    const counts = { checklistTotal: items.length, checklistDone: items.filter((item) => item.done).length };
    client.setQueryData<Card>(['card', card.id], (current) => (current ? { ...current, ...counts } : current));
    if (card.columnId)
      client.setQueryData<ColumnCards>(['column-cards', card.columnId], (data) =>
        data ? patchCard(data, card.id, counts) : data,
      );
    void client.invalidateQueries({ queryKey: ['card-activity', card.id] });
    void client.invalidateQueries({ queryKey: ['search', card.boardId] });
  };
  const refresh = async () => {
    const fresh = await client.fetchQuery({
      queryKey: key,
      queryFn: () => unwrap(api.GET('/api/cards/{id}/checklist', { params: { path: { id: card.id } } })),
      staleTime: 0,
    });
    syncCounts(fresh.items);
  };
  const failed = (error: unknown) => {
    toast.show(
      error instanceof ApiError && error.code === 'CHECKLIST_FULL' ? t('checklist.full') : t('error.generic'),
      'error',
    );
    void client.invalidateQueries({ queryKey: key });
  };

  const add = useMutation({
    mutationFn: (value: string) =>
      unwrap(api.POST('/api/cards/{id}/checklist', { params: { path: { id: card.id } }, body: { text: value } })),
    onSuccess: () => {
      setText('');
      return refresh();
    },
    onError: failed,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; text?: string; done?: boolean; afterId?: string | null }) =>
      unwrap(api.PATCH('/api/checklist-items/{id}', { params: { path: { id } }, body })),
    onMutate: async ({ id, done, text: newText }) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData<Checklist>(key);
      client.setQueryData<Checklist>(key, (data) =>
        data
          ? {
              ...data,
              items: data.items.map((item) =>
                item.id === id
                  ? {
                      ...item,
                      ...(done === undefined ? {} : { done }),
                      ...(newText === undefined ? {} : { text: newText }),
                    }
                  : item,
              ),
            }
          : data,
      );
      return { before };
    },
    onError: (error, _input, context) => {
      client.setQueryData(key, context?.before);
      failed(error);
    },
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => unwrapEmpty(api.DELETE('/api/checklist-items/{id}', { params: { path: { id } } })),
    onSuccess: refresh,
    onError: failed,
  });

  const items = list.data?.items ?? [];
  const done = items.filter((item) => item.done).length;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (value) add.mutate(value);
  };

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = items.findIndex((item) => item.id === active.id);
    const to = items.findIndex((item) => item.id === over.id);
    if (from === -1 || to === -1) return;
    const moved = arrayMove(items, from, to);
    client.setQueryData<Checklist>(key, (data) => (data ? { ...data, items: moved } : data));
    update.mutate({ id: String(active.id), afterId: moved[to - 1]?.id ?? null });
  };

  return (
    <div className="checklist">
      <div className="checklist__progress">
        <progress
          max={Math.max(items.length, 1)}
          value={done}
          aria-label={t('checklist.progress', { done, total: items.length })}
        />
        <span>
          {done} / {items.length}
        </span>
      </div>
      {list.isPending && <p className="column__note">{t('common.loading')}</p>}
      {list.isError && (
        <button type="button" className="btn" onClick={() => void list.refetch()}>
          {t('common.retry')}
        </button>
      )}
      {list.isSuccess && items.length === 0 && <p className="column__note">{t('checklist.empty')}</p>}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
          <ul className="checklist__list">
            {items.map((item) => (
              <Row
                key={item.id}
                item={item}
                canEdit={canEdit}
                editing={editing === item.id}
                onToggle={(value) => update.mutate({ id: item.id, done: value })}
                onEdit={() => setEditing(item.id)}
                onRename={(value) => {
                  setEditing(null);
                  if (value && value !== item.text) update.mutate({ id: item.id, text: value });
                }}
                onCancelEdit={() => setEditing(null)}
                onDelete={() => remove.mutate(item.id)}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {canEdit && (
        <form className="checklist__add" onSubmit={submit}>
          <label className="visually-hidden" htmlFor="checklist-new">
            {t('checklist.add')}
          </label>
          <input
            id="checklist-new"
            className="input"
            value={text}
            maxLength={300}
            placeholder={t('checklist.addPlaceholder')}
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit" className="btn btn--primary" disabled={add.isPending || text.trim() === ''}>
            {t('checklist.addSubmit')}
          </button>
        </form>
      )}
    </div>
  );
}

interface RowProps {
  item: Item;
  canEdit: boolean;
  editing: boolean;
  onToggle: (done: boolean) => void;
  onEdit: () => void;
  onRename: (text: string) => void;
  onCancelEdit: () => void;
  onDelete: () => void;
}

function Row({ item, canEdit, editing, onToggle, onEdit, onRename, onCancelEdit, onDelete }: RowProps) {
  const { t } = useI18n();
  const sortable = useSortable({ id: item.id, disabled: !canEdit });
  const [draft, setDraft] = useState(item.text);

  return (
    <li
      ref={sortable.setNodeRef}
      className="checklist__item"
      style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }}
    >
      {canEdit && (
        <button
          type="button"
          className="icon-btn checklist__grip"
          aria-label={t('checklist.drag', { text: item.text })}
          {...sortable.attributes}
          {...sortable.listeners}
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
      )}
      <input
        type="checkbox"
        checked={item.done}
        disabled={!canEdit}
        aria-label={t('checklist.toggle', { text: item.text })}
        onChange={(event) => onToggle(event.target.checked)}
      />
      {editing ? (
        <form
          className="checklist__edit"
          onSubmit={(event) => {
            event.preventDefault();
            onRename(draft.trim());
          }}
        >
          <input
            className="input"
            value={draft}
            maxLength={300}
            aria-label={t('checklist.rename')}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && onCancelEdit()}
          />
          <button type="submit" className="btn">
            {t('checklist.save')}
          </button>
        </form>
      ) : (
        <span className={`checklist__text${item.done ? ' checklist__text--done' : ''}`}>{item.text}</span>
      )}
      {canEdit && !editing && (
        <>
          <button
            type="button"
            className="icon-btn"
            aria-label={`${t('checklist.edit')}: ${item.text}`}
            onClick={() => {
              setDraft(item.text);
              onEdit();
            }}
          >
            <Pencil size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('checklist.delete', { text: item.text })}
            onClick={onDelete}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </>
      )}
    </li>
  );
}
