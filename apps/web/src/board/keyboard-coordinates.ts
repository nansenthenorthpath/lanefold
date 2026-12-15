import type { KeyboardCoordinateGetter } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { ITEM_SIZE } from './constants';

const COLUMN_STEP = 296;

export const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const type = (args.context.active?.data.current as { type?: string } | undefined)?.type;
  if (type === 'column') return sortableKeyboardCoordinates(event, args);

  const { x, y } = args.currentCoordinates;
  switch (event.code) {
    case 'ArrowRight':
      return { x: x + COLUMN_STEP, y };
    case 'ArrowLeft':
      return { x: x - COLUMN_STEP, y };
    case 'ArrowDown':
      return { x, y: y + ITEM_SIZE };
    case 'ArrowUp':
      return { x, y: y - ITEM_SIZE };
    default:
      return undefined;
  }
};
