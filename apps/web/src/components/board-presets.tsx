import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, unwrap } from '../api/client';
import { useI18n } from '../i18n/i18n';
import type { MessageKey } from '../i18n/locales/en';
import { useToast } from './Toast';

export interface Preset {
  id: string;
  label: MessageKey;
  columns: { key: MessageKey; wipLimit?: number; isDone?: boolean }[];
  summary?: MessageKey;
}

export const PRESETS: Preset[] = [
  {
    id: 'kanban',
    label: 'preset.kanban',
    columns: [
      { key: 'preset.col.todo' },
      { key: 'preset.col.inProgress', wipLimit: 5 },
      { key: 'preset.col.review', wipLimit: 3 },
      { key: 'preset.col.done', isDone: true },
    ],
  },
  {
    id: 'bugs',
    label: 'preset.bugs',
    columns: [
      { key: 'preset.col.new' },
      { key: 'preset.col.investigating', wipLimit: 6 },
      { key: 'preset.col.fixing', wipLimit: 4 },
      { key: 'preset.col.verify' },
      { key: 'preset.col.closed', isDone: true },
    ],
  },
  {
    id: 'content',
    label: 'preset.content',
    columns: [
      { key: 'preset.col.ideas' },
      { key: 'preset.col.drafting', wipLimit: 5 },
      { key: 'preset.col.editing', wipLimit: 3 },
      { key: 'preset.col.scheduled' },
      { key: 'preset.col.published', isDone: true },
    ],
  },
  {
    id: 'personal',
    label: 'preset.personal',
    columns: [
      { key: 'preset.col.today', wipLimit: 5 },
      { key: 'preset.col.thisWeek' },
      { key: 'preset.col.later' },
      { key: 'preset.col.done', isDone: true },
    ],
  },
  { id: 'blank', label: 'preset.blank', columns: [], summary: 'preset.blank.cols' },
];

export function PresetPicker({
  value,
  onChange,
  legend,
}: {
  value: string;
  onChange: (id: string) => void;
  legend: string;
}) {
  const { t } = useI18n();
  return (
    <fieldset className="presets">
      <legend className="group-label">{legend}</legend>
      {PRESETS.map((preset) => (
        <label key={preset.id} className={`preset${value === preset.id ? ' is-selected' : ''}`}>
          <input
            type="radio"
            name="preset"
            value={preset.id}
            checked={value === preset.id}
            onChange={() => onChange(preset.id)}
          />
          <span className="preset__name">{t(preset.label)}</span>
          <span className="preset__cols">
            {preset.summary ? t(preset.summary) : preset.columns.map((column) => t(column.key)).join(' → ')}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function useCreateBoard(presetId: string, onCreated?: () => void) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (values: { name: string }) => {
      const preset = PRESETS.find((item) => item.id === presetId) ?? PRESETS[0];
      const columns = preset?.columns.length
        ? preset.columns.map((column) => ({
            name: t(column.key),
            wipLimit: column.wipLimit ?? null,
            isDone: column.isDone ?? false,
          }))
        : undefined;
      return unwrap(api.POST('/api/boards', { body: { name: values.name, columns } }));
    },
    onError: () => toast.show(t('error.generic'), 'error'),
    onSuccess: async (board) => {
      await queryClient.invalidateQueries({ queryKey: ['boards'] });
      onCreated?.();
      navigate(`/boards/${board.id}`);
    },
  });
}
