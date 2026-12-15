import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { api, unwrap } from '../api/client';
import { Dialog } from './Dialog';
import { useToast } from './Toast';
import { useI18n } from '../i18n/i18n';
import type { MessageKey } from '../i18n/locales/en';

interface Preset {
  id: string;
  label: MessageKey;
  columns: { key: MessageKey; wipLimit?: number; isDone?: boolean }[];
}

const PRESETS: Preset[] = [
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
];

export function NewBoardDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [presetId, setPresetId] = useState('kanban');
  const schema = z.object({
    name: z.string().trim().min(1, t('validation.nameRequired')).max(120, t('validation.nameTooLong')),
  });
  const form = useForm<{ name: string }>({ resolver: zodResolver(schema), defaultValues: { name: '' } });

  const create = useMutation({
    mutationFn: (values: { name: string }) => {
      const preset = PRESETS.find((item) => item.id === presetId) ?? PRESETS[0];
      const columns = preset?.columns.map((column) => ({
        name: t(column.key),
        wipLimit: column.wipLimit ?? null,
        isDone: column.isDone ?? false,
      }));
      return unwrap(api.POST('/api/boards', { body: { name: values.name, columns } }));
    },
    onError: () => toast.show(t('error.generic'), 'error'),
    onSuccess: async (board) => {
      await queryClient.invalidateQueries({ queryKey: ['boards'] });
      form.reset();
      onClose();
      navigate(`/boards/${board.id}`);
    },
  });

  return (
    <Dialog open={open} title={t('boards.newTitle')} onClose={onClose}>
      <form onSubmit={form.handleSubmit((values) => create.mutate(values))} noValidate>
        <div className="field">
          <label htmlFor="board-name">{t('boards.nameLabel')}</label>
          <input
            id="board-name"
            className="input"
            placeholder={t('boards.namePlaceholder')}
            aria-invalid={form.formState.errors.name ? 'true' : 'false'}
            aria-describedby="board-name-error"
            autoFocus
            {...form.register('name')}
          />
          <span id="board-name-error" className="field__error">
            {form.formState.errors.name?.message}
          </span>
        </div>
        <fieldset className="presets">
          <legend className="group-label">{t('boards.preset')}</legend>
          {PRESETS.map((preset) => (
            <label key={preset.id} className={`preset${presetId === preset.id ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="preset"
                value={preset.id}
                checked={presetId === preset.id}
                onChange={() => setPresetId(preset.id)}
              />
              <span className="preset__name">{t(preset.label)}</span>
              <span className="preset__cols">{preset.columns.map((column) => t(column.key)).join(' → ')}</span>
            </label>
          ))}
        </fieldset>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn--primary" disabled={create.isPending}>
            {t('common.create')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
