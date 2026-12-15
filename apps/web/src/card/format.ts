import { useI18n } from '../i18n/i18n';
import type { BoardDetail } from '../board/board-cache';

const FIELDS = [
  'title',
  'description',
  'priority',
  'assigneeId',
  'deadline',
  'labelIds',
  'columnId',
  'position',
  'custom',
];

export function useFormat(board: BoardDetail) {
  const { t, locale } = useI18n();

  const memberName = (id: string | null) =>
    id ? (board.members.find((member) => member.userId === id)?.name ?? t('history.someone')) : t('history.someone');
  const columnName = (id: unknown) => board.columns.find((column) => column.id === id)?.name ?? '—';
  const labelNames = (ids: unknown) =>
    Array.isArray(ids)
      ? ids
          .map((id) => board.labels.find((label) => label.id === id)?.name ?? '')
          .filter(Boolean)
          .join(', ') || t('history.empty')
      : t('history.empty');

  const show = (field: string, value: unknown): string => {
    if (value === null || value === undefined || value === '') return t('history.empty');
    if (field.startsWith('custom.')) return String(value);
    switch (field) {
      case 'priority':
        return t(`priority.${String(value)}` as 'priority.LOW');
      case 'assigneeId':
        return memberName(String(value));
      case 'deadline':
        return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
          new Date(String(value)),
        );
      case 'labelIds':
        return labelNames(value);
      case 'columnId':
        return columnName(value);
      case 'custom':
        return (
          Object.entries(value as Record<string, unknown>)
            .map(
              ([key, entry]) => `${board.customFields.find((item) => item.key === key)?.name ?? key}: ${String(entry)}`,
            )
            .join(', ') || t('history.empty')
        );
      default:
        return String(value);
    }
  };

  const fieldName = (field: string): string => {
    if (field.startsWith('custom.')) {
      const key = field.slice('custom.'.length);
      return board.customFields.find((item) => item.key === key)?.name ?? key;
    }
    return FIELDS.includes(field) ? t(`field.${field}` as 'field.title') : field;
  };

  return { show, fieldName, memberName, columnName };
}
