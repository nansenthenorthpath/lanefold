import { BOARD_ACTIONS, can } from './board-policy';

describe('board policy', () => {
  it('lets every member read the board', () => {
    expect(can('OWNER', 'board.read')).toBe(true);
    expect(can('EDITOR', 'board.read')).toBe(true);
    expect(can('VIEWER', 'board.read')).toBe(true);
  });

  it('never lets a viewer change anything', () => {
    const changing = BOARD_ACTIONS.filter((action) => action !== 'board.read');
    for (const action of changing) {
      expect(can('VIEWER', action), action).toBe(false);
    }
  });

  it('lets editors work with cards and columns but not manage the board', () => {
    expect(can('EDITOR', 'card.write')).toBe(true);
    expect(can('EDITOR', 'column.write')).toBe(true);
    expect(can('EDITOR', 'customField.manage')).toBe(false);
    expect(can('EDITOR', 'board.manage')).toBe(false);
  });

  it('reserves board settings for the owner', () => {
    expect(can('OWNER', 'customField.manage')).toBe(true);
    expect(can('OWNER', 'board.manage')).toBe(true);
  });
});
