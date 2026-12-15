import { useDraggable } from '@dnd-kit/core';
import { ListChecks, Lock, Link2 } from 'lucide-react';
import { memo } from 'react';
import { useI18n } from '../i18n/i18n';
import { Avatar } from '../ui/Avatar';
import type { BoardDetail, Card } from './board-cache';
import { CARD_HEIGHT } from './constants';
import { useCardEditors } from './presence';

interface TileProps {
  card: Card;
  board: BoardDetail;
  draggable: boolean;
  overlay?: boolean;
  style?: React.CSSProperties;
  onOpen?: (card: Card) => void;
}

export const CardTile = memo(function CardTile({ card, board, draggable, overlay = false, style, onOpen }: TileProps) {
  const { t, locale } = useI18n();
  const drag = useDraggable({ id: `card:${card.id}`, data: { type: 'card', card }, disabled: !draggable || overlay });
  const assignee = board.members.find((member) => member.userId === card.assigneeId);
  const labels = board.labels.filter((label) => card.labelIds.includes(label.id));
  const deadline = card.deadline ? new Date(card.deadline) : null;
  const overdue = deadline !== null && deadline.getTime() < Date.now();
  const priority = t(`priority.${card.priority}`);
  const editors = useCardEditors(board.id, card.id);

  return (
    <article
      ref={overlay ? undefined : drag.setNodeRef}
      className={`ct${drag.isDragging ? ' is-dragging' : ''}${overlay ? ' is-overlay' : ''}`}
      data-priority={card.priority.toLowerCase()}
      style={{ height: CARD_HEIGHT, ...style }}
      aria-label={t('board.dragCard', { title: card.title })}
      {...(overlay ? {} : draggable ? drag.attributes : { role: 'button', tabIndex: 0 })}
      {...(overlay || !draggable ? {} : drag.listeners)}
      onClick={() => onOpen?.(card)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && onOpen) {
          event.preventDefault();
          onOpen(card);
          return;
        }
        if (draggable) drag.listeners?.onKeyDown?.(event);
      }}
    >
      <h3 className="ct__title">{card.title}</h3>
      {editors.length > 0 && !overlay && (
        <span
          className="ct__editing"
          title={t('presence.editingCard', { name: editors.map((user) => user.name).join(', ') })}
        >
          <span className="ct__editing-dot" aria-hidden="true" />
          <span className="visually-hidden">
            {t('presence.editingCard', { name: editors.map((user) => user.name).join(', ') })}
          </span>
        </span>
      )}
      <div className="ct__meta">
        {(card.priority === 'HIGH' || card.priority === 'URGENT') && (
          <span className={`ct__prio ct__prio--${card.priority.toLowerCase()}`} title={priority}>
            {priority}
          </span>
        )}
        {labels.slice(0, 2).map((label) => (
          <span key={label.id} className="ct__label" style={{ ['--tint' as string]: label.color }}>
            {label.name}
          </span>
        ))}
        {labels.length > 2 && <span className="ct__more num">+{labels.length - 2}</span>}
        <span className="ct__spacer" />
        {deadline && (
          <span className={`ct__due num${overdue ? ' is-late' : ''}`} title={overdue ? t('card.overdue') : undefined}>
            {new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(deadline)}
          </span>
        )}
        {card.checklistTotal > 0 && (
          <span
            className={`ct__stat num${card.checklistDone === card.checklistTotal ? ' is-done' : ''}`}
            title={t('checklist.progress', { done: card.checklistDone, total: card.checklistTotal })}
          >
            <ListChecks size={12} aria-hidden="true" />
            {card.checklistDone}/{card.checklistTotal}
            <span className="visually-hidden">{t('checklist.title')}</span>
          </span>
        )}
        {card.blocks > 0 && (
          <span className="ct__stat num" title={t('card.blocksCards', { count: card.blocks })}>
            <Link2 size={12} aria-hidden="true" />
            {card.blocks}
            <span className="visually-hidden">{t('card.blocksCards', { count: card.blocks })}</span>
          </span>
        )}
        {card.openBlockers > 0 && (
          <span className="ct__stat is-blocked num" title={t('card.blockedBy', { count: card.openBlockers })}>
            <Lock size={12} aria-hidden="true" />
            {card.openBlockers}
            <span className="visually-hidden">{t('card.blockedBy', { count: card.openBlockers })}</span>
          </span>
        )}
        {assignee ? (
          <Avatar name={assignee.name} seed={assignee.userId} size={20} />
        ) : (
          <span className="ct__nobody" title={t('card.unassigned')} />
        )}
      </div>
    </article>
  );
});
