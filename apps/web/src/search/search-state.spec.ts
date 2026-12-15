import {
  activeCount,
  apiQuery,
  clearFilters,
  EMPTY_STATE,
  isFiltering,
  parseState,
  setCustom,
  toggle,
  toggleCustom,
  toParams,
} from './search-state';

describe('search state in the address', () => {
  it('round-trips every field', () => {
    const state = {
      ...EMPTY_STATE,
      q: 'платіжка',
      assignee: ['u1', 'none'],
      priority: ['HIGH', 'URGENT'],
      label: ['l1'],
      blocked: ['yes'],
      checklistOpen: true,
      deadlineFrom: '2026-12-01',
      deadlineTo: '2026-12-31',
      cf: { team: 'Platform,Growth', 'points.min': '3' },
      archived: true,
      view: 'list' as const,
    };
    expect(parseState(toParams(state))).toEqual(state);
  });

  it('leaves out empty values so the address stays short', () => {
    expect(toParams(EMPTY_STATE).toString()).toBe('');
    expect(toParams({ ...EMPTY_STATE, q: '  ' }).toString()).toBe('');
  });

  it('reads an unknown view as the board', () => {
    expect(parseState(new URLSearchParams('view=grid')).view).toBe('board');
  });

  it('does not send the view to the server', () => {
    expect(apiQuery({ ...EMPTY_STATE, q: 'a', view: 'list' })).toEqual({ q: 'a' });
  });
});

describe('editing the state', () => {
  it('toggles values of a group on and off', () => {
    const on = toggle(EMPTY_STATE, 'priority', 'HIGH');
    expect(on.priority).toEqual(['HIGH']);
    expect(toggle(on, 'priority', 'URGENT').priority).toEqual(['HIGH', 'URGENT']);
    expect(toggle(on, 'priority', 'HIGH').priority).toEqual([]);
  });

  it('keeps custom field values as a comma list and drops empty ones', () => {
    const one = toggleCustom(EMPTY_STATE, 'team', 'A');
    expect(one.cf).toEqual({ team: 'A' });
    expect(toggleCustom(one, 'team', 'B').cf).toEqual({ team: 'A,B' });
    expect(toggleCustom(one, 'team', 'A').cf).toEqual({});
    expect(setCustom(one, 'team', '').cf).toEqual({});
  });

  it('counts active filters and detects filtering', () => {
    expect(isFiltering(EMPTY_STATE)).toBe(false);
    const state = { ...toggle(EMPTY_STATE, 'label', 'l1'), q: 'x', cf: { team: 'A', 'points.min': '1' } };
    expect(isFiltering(state)).toBe(true);
    expect(activeCount(state)).toBe(3);
  });

  it('clears filters but keeps the view', () => {
    expect(clearFilters({ ...EMPTY_STATE, q: 'a', view: 'list' })).toEqual({ ...EMPTY_STATE, view: 'list' });
  });
});
