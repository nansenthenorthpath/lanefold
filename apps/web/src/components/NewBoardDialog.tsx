import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Dialog } from './Dialog';
import { PresetPicker, useCreateBoard } from './board-presets';
import { useI18n } from '../i18n/i18n';

export function NewBoardDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [presetId, setPresetId] = useState('kanban');
  const schema = z.object({
    name: z.string().trim().min(1, t('validation.nameRequired')).max(120, t('validation.nameTooLong')),
  });
  const form = useForm<{ name: string }>({ resolver: zodResolver(schema), defaultValues: { name: '' } });

  const create = useCreateBoard(presetId, () => {
    form.reset();
    onClose();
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
        <PresetPicker value={presetId} onChange={setPresetId} legend={t('boards.preset')} />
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
