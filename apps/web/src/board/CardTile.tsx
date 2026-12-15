import { useDraggable } from '@dnd-kit/core';
import {
  AlertCircle,
  CalendarDays,
  ChevronsUp,
  Equal,
  ChevronDown,
  Flame,
  Link2,
  ListChecks,
  Lock,
} from 'lucide-react';
import { memo } from 'react';
import { useI18n } from '../i18n/i18n';
import type { BoardDetail, Card } from './board-cache';
import { CARD_HEIGHT } from './constants';

const PRIORITY_ICON = { LOW: ChevronDown, MEDIUM: Equal, HIGH: ChevronsUp, URGENT: Flame } as const;

interface TileProps {
  card: Card;
  board: BoardDetail;
  draggable: boolean;
  overlay?: boolean;
  style?: React.CSSProperties;
  onOpen?: (card: Card) => void;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export const CardTile = memo(function CardTile({ card, board, draggable, overlay = false, style, onOpen }: TileProps) {
  const { t, locale } = useI18n();
  const drag = useDraggable({ id: `card:${card.id}`, data: { type: 'card', card }, disabled: !draggable || overlay });
  const assignee = board.members.find((member) => member.userId === card.assigneeId);
  const labels = board.labels.filter((label) => card.labelIds.includes(label.id));
  const Priority = PRIORITY_ICON[card.priority];
  const deadline = card.deadline ? new Date(card.deadline) : null;
  const overdue = deadline !== null && deadline.getTime() < Date.now();

  return (
    <article
      ref={overlay ? undefined : drag.setNodeRef}
      className={`tile${drag.isDragging ? ' tile--dragging' : ''}${overlay ? ' tile--overlay' : ''}`}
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
      <h3 className="tile__title">{card.title}</h3>
      <div className="tile__meta">
        <span
          className={`tile__priority tile__priority--${card.priority.toLowerCase()}`}
          title={t(`priority.${card.priority}`)}
        >
          <Priority size={14} aria-hidden="true" />
          <span className="visually-hidden">{t(`priority.${card.priority}`)}</span>
        </span>
        {labels.slice(0, 2).map((label) => (
          <span key={label.id} className="tile__label" style={{ borderColor: label.color }}>
            <span className="tile__dot" style={{ background: label.color }} />
            {label.name}
          </span>
        ))}
        {labels.length > 2 && <span className="tile__more">+{labels.length - 2}</span>}
        {deadline && (
          <span className={`tile__deadline${overdue ? ' tile__deadline--overdue' : ''}`}>
            {overdue ? (
              <AlertCircle size={13} aria-label={t('card.overdue')} />
            ) : (
              <CalendarDays size={13} aria-hidden="true" />
            )}
            {new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(deadline)}
          </span>
        )}
        {card.checklistTotal > 0 && (
          <span
            className={`tile__dep${card.checklistDone === card.checklistTotal ? ' tile__dep--done' : ''}`}
            title={t('checklist.progress', { done: card.checklistDone, total: card.checklistTotal })}
          >
            <ListChecks size={13} aria-hidden="true" />
            {card.checklistDone} / {card.checklistTotal}
            <span className="visually-hidden">{t('checklist.title')}</span>
          </span>
        )}
        {card.openBlockers > 0 && (
          <span className="tile__dep tile__dep--blocked" title={t('card.blockedBy', { count: card.openBlockers })}>
            <Lock size={13} aria-hidden="true" />
            {card.openBlockers}
            <span className="visually-hidden">{t('card.blockedBy', { count: card.openBlockers })}</span>
          </span>
        )}
        {card.blocks > 0 && (
          <span className="tile__dep" title={t('card.blocksCards', { count: card.blocks })}>
            <Link2 size={13} aria-hidden="true" />
            {card.blocks}
            <span className="visually-hidden">{t('card.blocksCards', { count: card.blocks })}</span>
          </span>
        )}
        <span className="tile__spacer" />
        {assignee ? (
          <span className="tile__avatar" title={assignee.name}>
            {initials(assignee.name)}
          </span>
        ) : (
          <span className="tile__avatar tile__avatar--empty" title={t('card.unassigned')} />
        )}
      </div>
    </article>
  );
});
