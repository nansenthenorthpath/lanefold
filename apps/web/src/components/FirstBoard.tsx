import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useI18n } from '../i18n/i18n';
import { PresetPicker, useCreateBoard } from './board-presets';

export function FirstBoard() {
  const { t } = useI18n();
  const [presetId, setPresetId] = useState('kanban');
  const schema = z.object({
    name: z.string().trim().min(1, t('validation.nameRequired')).max(120, t('validation.nameTooLong')),
  });
  const form = useForm<{ name: string }>({
    resolver: zodResolver(schema),
    defaultValues: { name: t('boards.first.defaultName') },
  });
  const create = useCreateBoard(presetId);
  return (
    <section className="firstrun" aria-labelledby="firstrun-title">
      <h2 id="firstrun-title" className="firstrun__title">
        {t('boards.first.title')}
      </h2>
      <p className="empty__body">{t('boards.first.body')}</p>
      <form onSubmit={form.handleSubmit((values) => create.mutate(values))} noValidate>
        <div className="field">
          <label htmlFor="first-board-name">{t('boards.first.name')}</label>
          <input
            id="first-board-name"
            className="input"
            aria-invalid={form.formState.errors.name ? 'true' : 'false'}
            aria-describedby="first-board-name-error"
            {...form.register('name')}
          />
          <span id="first-board-name-error" className="field__error">
            {form.formState.errors.name?.message}
          </span>
        </div>
        <PresetPicker value={presetId} onChange={setPresetId} legend={t('boards.preset')} />
        <div className="firstrun__actions">
          <button type="submit" className="btn btn--primary" disabled={create.isPending}>
            {create.isPending ? t('boards.first.creating') : t('boards.first.submit')}
          </button>
        </div>
      </form>
    </section>
  );
}
