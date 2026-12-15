export type FacetGroup = 'assignee' | 'priority' | 'label' | 'blocked';

export interface SearchState {
  q: string;
  assignee: string[];
  priority: string[];
  label: string[];
  blocked: string[];
  checklistOpen: boolean;
  deadlineFrom: string;
  deadlineTo: string;
  cf: Record<string, string>;
  archived: boolean;
  view: 'board' | 'list';
}

export const EMPTY_STATE: SearchState = {
  q: '',
  assignee: [],
  priority: [],
  label: [],
  blocked: [],
  checklistOpen: false,
  deadlineFrom: '',
  deadlineTo: '',
  cf: {},
  archived: false,
  view: 'board',
};

const split = (value: string | null): string[] => (value ? value.split(',').filter((part) => part.length > 0) : []);

export function parseState(params: URLSearchParams): SearchState {
  const cf: Record<string, string> = {};
  for (const [key, value] of params) if (key.startsWith('cf.') && value) cf[key.slice(3)] = value;
  return {
    q: params.get('q') ?? '',
    assignee: split(params.get('assignee')),
    priority: split(params.get('priority')),
    label: split(params.get('label')),
    blocked: split(params.get('blocked')),
    checklistOpen: params.get('checklist') === 'open',
    deadlineFrom: params.get('deadlineFrom') ?? '',
    deadlineTo: params.get('deadlineTo') ?? '',
    cf,
    archived: params.get('archived') === 'true',
    view: params.get('view') === 'list' ? 'list' : 'board',
  };
}

export function toParams(state: SearchState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.q.trim()) params.set('q', state.q.trim());
  for (const group of ['assignee', 'priority', 'label', 'blocked'] as const) {
    if (state[group].length > 0) params.set(group, state[group].join(','));
  }
  if (state.checklistOpen) params.set('checklist', 'open');
  if (state.deadlineFrom) params.set('deadlineFrom', state.deadlineFrom);
  if (state.deadlineTo) params.set('deadlineTo', state.deadlineTo);
  for (const [key, value] of Object.entries(state.cf).sort(([a], [b]) => a.localeCompare(b)))
    if (value) params.set(`cf.${key}`, value);
  if (state.archived) params.set('archived', 'true');
  if (state.view === 'list') params.set('view', 'list');
  return params;
}

export function apiQuery(state: SearchState): Record<string, string> {
  const params = toParams({ ...state, view: 'board' });
  return Object.fromEntries(params);
}

export function isFiltering(state: SearchState): boolean {
  return (
    state.q.trim() !== '' ||
    state.assignee.length > 0 ||
    state.priority.length > 0 ||
    state.label.length > 0 ||
    state.blocked.length > 0 ||
    state.checklistOpen ||
    state.deadlineFrom !== '' ||
    state.deadlineTo !== '' ||
    Object.keys(state.cf).length > 0 ||
    state.archived
  );
}

export function activeCount(state: SearchState): number {
  return (
    (state.assignee.length > 0 ? 1 : 0) +
    (state.priority.length > 0 ? 1 : 0) +
    (state.label.length > 0 ? 1 : 0) +
    (state.blocked.length > 0 ? 1 : 0) +
    (state.checklistOpen ? 1 : 0) +
    (state.deadlineFrom || state.deadlineTo ? 1 : 0) +
    Object.keys(state.cf).length +
    (state.archived ? 1 : 0)
  );
}

export function toggle(state: SearchState, group: FacetGroup, value: string): SearchState {
  const current = state[group];
  return {
    ...state,
    [group]: current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
  };
}

export function toggleCustom(state: SearchState, key: string, value: string): SearchState {
  const current = state.cf[key] ? state.cf[key].split(',') : [];
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  return setCustom(state, key, next.join(','));
}

export function setCustom(state: SearchState, key: string, value: string): SearchState {
  const cf = { ...state.cf };
  if (value) cf[key] = value;
  else delete cf[key];
  return { ...state, cf };
}

export function clearFilters(state: SearchState): SearchState {
  return { ...EMPTY_STATE, view: state.view };
}
