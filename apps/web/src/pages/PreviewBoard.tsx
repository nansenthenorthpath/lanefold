import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { useState } from 'react';
import { useI18n } from '../i18n/i18n';
import type { MessageKey } from '../i18n/locales/en';
import { Avatar } from '../ui/Avatar';

interface PreviewCard {
  key: MessageKey;
  who: string;
  tag?: MessageKey;
  late?: boolean;
  done?: [number, number];
}

type ColumnId = 'todo' | 'doing' | 'review';

const COLUMNS: { id: ColumnId; name: MessageKey; limit?: number }[] = [
  { id: 'todo', name: 'preview.col.todo' },
  { id: 'doing', name: 'preview.col.doing', limit: 4 },
  { id: 'review', name: 'preview.col.review', limit: 3 },
];

const CARDS: Record<string, PreviewCard> = {
  c1: { key: 'preview.card.1', who: 'Sophia Morgan', tag: 'preview.tag.design' },
  c2: { key: 'preview.card.2', who: 'Daniel Carter' },
  c3: { key: 'preview.card.3', who: 'Olivia Bennett', tag: 'preview.tag.bug', done: [2, 4] },
  c4: { key: 'preview.card.4', who: 'Thomas Miller', late: true },
  c5: { key: 'preview.card.5', who: 'Emma Walker', tag: 'preview.tag.perf' },
  c6: { key: 'preview.card.6', who: 'Andrew Collins', tag: 'preview.tag.feature' },
};

const INITIAL: Record<ColumnId, string[]> = { todo: ['c1', 'c2'], doing: ['c3', 'c4', 'c5'], review: ['c6'] };

function Card({ id, overlay = false }: { id: string; overlay?: boolean }) {
  const { t } = useI18n();
  const card = CARDS[id] as PreviewCard;
  const drag = useDraggable({ id, disabled: overlay });
  return (
    <div
      ref={overlay ? undefined : drag.setNodeRef}
      className={`preview__card${drag.isDragging ? ' is-dragging' : ''}${overlay ? ' is-overlay' : ''}`}
      {...(overlay ? {} : { ...drag.attributes, ...drag.listeners })}
    >
      <span className="preview__title">{t(card.key)}</span>
      <span className="preview__foot">
        {card.tag && <span className="preview__tag">{t(card.tag)}</span>}
        {card.done && (
          <span className="num preview__meta">
            {card.done[0]}/{card.done[1]}
          </span>
        )}
        {card.late && <span className="preview__late">{t('preview.late')}</span>}
        <Avatar name={card.who} size={20} />
      </span>
    </div>
  );
}

function Column({ id, name, limit, cards }: { id: ColumnId; name: MessageKey; limit?: number; cards: string[] }) {
  const { t } = useI18n();
  const drop = useDroppable({ id });
  const full = limit !== undefined && cards.length >= limit;
  return (
    <div ref={drop.setNodeRef} className={`preview__col${drop.isOver ? (full ? ' is-blocked' : ' is-over') : ''}`}>
      <div className="preview__head">
        <span>{t(name)}</span>
        <span className="num">{limit ? `${cards.length}/${limit}` : cards.length}</span>
      </div>
      {cards.map((card) => (
        <Card key={card} id={card} />
      ))}
    </div>
  );
}

export function PreviewBoard() {
  const { t } = useI18n();
  const [columns, setColumns] = useState(INITIAL);
  const [active, setActive] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor),
  );

  const onEnd = (event: DragEndEvent) => {
    setActive(null);
    const to = event.over?.id as ColumnId | undefined;
    const id = String(event.active.id);
    if (!to) return;
    setColumns((current) => {
      const from = (Object.keys(current) as ColumnId[]).find((key) => current[key].includes(id));
      const limit = COLUMNS.find((column) => column.id === to)?.limit;
      if (!from || from === to || (limit !== undefined && current[to].length >= limit)) return current;
      return { ...current, [from]: current[from].filter((item) => item !== id), [to]: [...current[to], id] };
    });
  };

  return (
    <div className="preview" role="group" aria-label={t('preview.label')}>
      <div className="preview__bar">{t('preview.board')}</div>
      <DndContext
        sensors={sensors}
        onDragStart={(event) => setActive(String(event.active.id))}
        onDragEnd={onEnd}
        onDragCancel={() => setActive(null)}
      >
        <div className="preview__cols">
          {COLUMNS.map((column) => (
            <Column key={column.id} id={column.id} name={column.name} limit={column.limit} cards={columns[column.id]} />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>{active ? <Card id={active} overlay /> : null}</DragOverlay>
      </DndContext>
    </div>
  );
}
