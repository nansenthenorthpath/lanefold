import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Dialog } from '../components/Dialog';
import { useI18n } from '../i18n/i18n';
import type { Column } from './board-cache';
import { useColumnActions } from './use-board-mutations';

interface Props {
  boardId: string;
  columns: Column[];
  open: boolean;
  column: Column | null;
  isOwner: boolean;
  onClose: () => void;
}

interface Values {
  name: string;
  wipLimit: string;
  isDone: boolean;
}

export function ColumnDialog({ boardId, columns, open, column, isOwner, onClose }: Props) {
  const { t } = useI18n();
  const actions = useColumnActions(boardId, columns);
  const schema = z.object({
    name: z.string().trim().min(1, t('validation.nameRequired')).max(80, t('validation.nameTooLong')),
    wipLimit: z.string().regex(/^\d*$/, t('validation.limitInvalid')),
    isDone: z.boolean(),
  });
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    values: { name: column?.name ?? '', wipLimit: column?.wipLimit?.toString() ?? '', isDone: column?.isDone ?? false },
  });

  const submit = form.handleSubmit((values) => {
    const wipLimit = values.wipLimit === '' ? null : Number(values.wipLimit);
    if (wipLimit === 0) {
      form.setError('wipLimit', { message: t('validation.limitInvalid') });
      return;
    }
    const done = isOwner ? { isDone: values.isDone } : {};
    const options = { onSuccess: onClose };
    if (column) actions.update.mutate({ id: column.id, name: values.name, wipLimit, ...done }, options);
    else actions.create.mutate({ name: values.name, wipLimit, ...done }, options);
  });

  const errors = form.formState.errors;
  return (
    <Dialog open={open} title={column ? t('board.editColumn') : t('board.newColumn')} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="column-name">{t('board.columnName')}</label>
          <input
            id="column-name"
            className="input"
            aria-invalid={errors.name ? 'true' : 'false'}
            autoFocus
            {...form.register('name')}
          />
          <span className="field__error">{errors.name?.message}</span>
        </div>
        <div className="field">
          <label htmlFor="column-wip">{t('board.wipLimit')}</label>
          <input
            id="column-wip"
            className="input"
            inputMode="numeric"
            aria-invalid={errors.wipLimit ? 'true' : 'false'}
            {...form.register('wipLimit')}
          />
          <span className="field__error">{errors.wipLimit?.message ?? ''}</span>
          <span className="hint">{t('board.wipLimitHint')}</span>
        </div>
        {isOwner && (
          <label className="check">
            <input type="checkbox" {...form.register('isDone')} />
            <span>{t('board.isDone')}</span>
          </label>
        )}
        <div className="dialog__actions">
          {column && (
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => actions.remove.mutate(column.id, { onSuccess: onClose })}
              disabled={actions.remove.isPending}
            >
              {t('board.deleteColumn')}
            </button>
          )}
          <span className="topbar__spacer" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={actions.create.isPending || actions.update.isPending}
          >
            {column ? t('board.save') : t('common.create')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
