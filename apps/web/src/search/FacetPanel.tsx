import type { BoardDetail } from '../board/board-cache';
import { useI18n } from '../i18n/i18n';
import { SavedFilters } from './SavedFilters';
import { clearFilters, setCustom, toggle, toggleCustom, type FacetGroup, type SearchState } from './search-state';
import type { SearchResult } from './use-search';

type Facet = { value: string; count: number };

interface Props {
  board: BoardDetail;
  state: SearchState;
  facets: SearchResult['facets'] | undefined;
  onChange: (next: SearchState) => void;
}

export function FacetPanel({ board, state, facets, onChange }: Props) {
  const { t } = useI18n();
  const countOf = (list: Facet[] | undefined, value: string) => list?.find((facet) => facet.value === value)?.count;

  const memberName = (id: string) =>
    id === 'none' ? t('card.unassigned') : (board.members.find((member) => member.userId === id)?.name ?? id);
  const labelOf = (id: string) => board.labels.find((label) => label.id === id);

  const group = (id: FacetGroup, title: string, values: { value: string; text: string; color?: string }[]) => (
    <fieldset className="facet" key={id}>
      <legend>{title}</legend>
      {values.map((entry) => {
        const count = countOf(facets?.[id], entry.value);
        const checked = state[id].includes(entry.value);
        return (
          <label key={entry.value} className={`facet__row${count === 0 && !checked ? ' facet__row--empty' : ''}`}>
            <input type="checkbox" checked={checked} onChange={() => onChange(toggle(state, id, entry.value))} />
            {entry.color && <span className="tile__dot" style={{ background: entry.color }} />}
            <span className="facet__text">{entry.text}</span>
            <span className="facet__count">{count ?? '–'}</span>
          </label>
        );
      })}
    </fieldset>
  );

  return (
    <aside className="facets" aria-label={t('search.filters')}>
      <SavedFilters boardId={board.id} state={state} onApply={onChange} />
      {group('assignee', t('search.assignee'), [
        { value: 'none', text: memberName('none') },
        ...board.members.map((member) => ({ value: member.userId, text: member.name })),
      ])}
      {group(
        'priority',
        t('search.priority'),
        (['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const).map((value) => ({ value, text: t(`priority.${value}`) })),
      )}
      {group('blocked', t('search.blocked'), [
        { value: 'yes', text: t('search.blockedYes') },
        { value: 'no', text: t('search.blockedNo') },
      ])}
      {board.labels.length > 0 &&
        group(
          'label',
          t('search.labels'),
          board.labels.map((label) => ({
            value: label.id,
            text: labelOf(label.id)?.name ?? label.name,
            color: label.color,
          })),
        )}

      <fieldset className="facet">
        <legend>{t('search.deadline')}</legend>
        <div className="facet__range">
          <label>
            <span>{t('search.from')}</span>
            <input
              type="date"
              className="input"
              value={state.deadlineFrom}
              onChange={(event) => onChange({ ...state, deadlineFrom: event.target.value })}
            />
          </label>
          <label>
            <span>{t('search.to')}</span>
            <input
              type="date"
              className="input"
              value={state.deadlineTo}
              onChange={(event) => onChange({ ...state, deadlineTo: event.target.value })}
            />
          </label>
        </div>
      </fieldset>

      {board.customFields.map((field) => (
        <fieldset className="facet" key={field.id}>
          <legend>{field.name}</legend>
          {field.type === 'SELECT' &&
            (field.options ?? []).map((option) => {
              const selected = (state.cf[field.key]?.split(',') ?? []).includes(option);
              const count = countOf(facets?.custom[field.key], option);
              return (
                <label key={option} className={`facet__row${count === 0 && !selected ? ' facet__row--empty' : ''}`}>
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => onChange(toggleCustom(state, field.key, option))}
                  />
                  <span className="facet__text">{option}</span>
                  <span className="facet__count">{count ?? '–'}</span>
                </label>
              );
            })}
          {field.type === 'NUMBER' && (
            <div className="facet__range">
              <label>
                <span>{t('search.min')}</span>
                <input
                  type="number"
                  className="input"
                  value={state.cf[`${field.key}.min`] ?? ''}
                  onChange={(event) => onChange(setCustom(state, `${field.key}.min`, event.target.value))}
                />
              </label>
              <label>
                <span>{t('search.max')}</span>
                <input
                  type="number"
                  className="input"
                  value={state.cf[`${field.key}.max`] ?? ''}
                  onChange={(event) => onChange(setCustom(state, `${field.key}.max`, event.target.value))}
                />
              </label>
            </div>
          )}
          {field.type === 'DATE' && (
            <div className="facet__range">
              <label>
                <span>{t('search.from')}</span>
                <input
                  type="date"
                  className="input"
                  value={state.cf[`${field.key}.from`] ?? ''}
                  onChange={(event) => onChange(setCustom(state, `${field.key}.from`, event.target.value))}
                />
              </label>
              <label>
                <span>{t('search.to')}</span>
                <input
                  type="date"
                  className="input"
                  value={state.cf[`${field.key}.to`] ?? ''}
                  onChange={(event) => onChange(setCustom(state, `${field.key}.to`, event.target.value))}
                />
              </label>
            </div>
          )}
          {field.type === 'TEXT' && (
            <input
              className="input"
              value={state.cf[field.key] ?? ''}
              placeholder={t('search.exactValue')}
              onChange={(event) => onChange(setCustom(state, field.key, event.target.value))}
            />
          )}
        </fieldset>
      ))}

      <label className="check">
        <input
          type="checkbox"
          checked={state.checklistOpen}
          onChange={(event) => onChange({ ...state, checklistOpen: event.target.checked })}
        />
        <span>{t('search.checklistOpen')}</span>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={state.archived}
          onChange={(event) => onChange({ ...state, archived: event.target.checked })}
        />
        <span>{t('search.showArchived')}</span>
      </label>
      <button type="button" className="btn" onClick={() => onChange(clearFilters(state))}>
        {t('search.clearAll')}
      </button>
    </aside>
  );
}
