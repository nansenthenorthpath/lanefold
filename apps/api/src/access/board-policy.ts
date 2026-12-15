import { BoardRole } from '@lanefold/shared';

export const BOARD_ACTIONS = [
  'board.read',
  'column.write',
  'card.write',
  'customField.manage',
  'board.manage',
  'automation.manage',
  'import.manage',
] as const;
export type BoardAction = (typeof BOARD_ACTIONS)[number];

const ALLOWED: Record<BoardAction, readonly BoardRole[]> = {
  'board.read': ['OWNER', 'EDITOR', 'VIEWER'],
  'column.write': ['OWNER', 'EDITOR'],
  'card.write': ['OWNER', 'EDITOR'],
  'customField.manage': ['OWNER'],
  'board.manage': ['OWNER'],
  'automation.manage': ['OWNER'],
  'import.manage': ['OWNER'],
};

export function can(role: BoardRole, action: BoardAction): boolean {
  return ALLOWED[action].includes(role);
}
