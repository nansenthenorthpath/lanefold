import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Archive, ArchiveRestore, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, unwrap, unwrapEmpty } from '../api/client';
import { ApiError } from '../api/errors';
import { useCardEditors, useReportEditing } from '../board/presence';
import { Dialog } from '../components/Dialog';
import { Skeleton } from '../components/Skeleton';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';
import { Glass } from '../ui/Glass';
import {
  adjustCount,
  patchCard,
  removeCard,
  type BoardDetail,
  type Card,
  type ColumnCards,
} from '../board/board-cache';
import { ChecklistTab } from './ChecklistTab';
import { CommentsTab } from './CommentsTab';
import { ConflictDialog } from './ConflictDialog';
import { DependenciesTab } from './DependenciesTab';
import { HistoryList } from './HistoryList';
import { diffToPatch, isEmptyPatch, toFormValues, type CardPatch, type FormValues } from './card-form';
import { useCard, useCardActivity } from './use-card';

interface PanelProps {
  board: BoardDetail;
  cardId: string;
  onClose: () => void;
}

export function CardPanel({ board, cardId, onClose }: PanelProps) {
  const { t } = useI18n();
  const card = useCard(cardId);
  const ref = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(document.activeElement);

  useEffect(() => {
    ref.current?.focus();
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  useEffect(
    () => () => {
      const target = opener.current;
      if (target instanceof HTMLElement && target.isConnected) target.focus();
    },
    [],
  );

  const missing = card.error instanceof ApiError && [403, 404].includes(card.error.status);
  return (
    <>
      <div className="panel-backdrop" onClick={onClose} aria-hidden="true" />
      <aside ref={ref} className="panel" tabIndex={-1} role="complementary" aria-label={t('card.panelLabel')}>
        {!card.data && (
          <Glass as="div" size="sm" className="panel__bar">
            <span className="panel__spacer" />
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t('card.close')}>
              <X size={18} aria-hidden="true" />
            </button>
          </Glass>
        )}
        {card.isPending && (
          <div className="panel__body" role="status" aria-label={t('common.loading')}>
            <Skeleton width="70%" height={24} />
            <Skeleton height={90} />
            <Skeleton height={36} />
          </div>
        )}
        {missing && <p className="panel__body column__note">{t('card.missing')}</p>}
        {card.isError && !missing && (
          <div className="panel__body">
            <p role="alert">{t('card.loadError')}</p>
            <button type="button" className="btn" onClick={() => void card.refetch()}>
              {t('common.retry')}
            </button>
          </div>
        )}
        {card.data && <PanelContent key={card.data.id} board={board} card={card.data} onClose={onClose} />}
      </aside>
    </>
  );
}

function PanelContent({ board, card, onClose }: { board: BoardDetail; card: Card; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const writer = board.role !== 'VIEWER';
  const canEdit = writer && !card.archivedAt;
  const [tab, setTab] = useState<'details' | 'comments' | 'checklist' | 'dependencies' | 'history'>('details');
  const [base, setBase] = useState(card);
  const [conflict, setConflict] = useState<{ theirs: Card; mine: CardPatch } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const activity = useCardActivity(card.id, tab === 'history');
  useReportEditing(board.id, card.id, canEdit);
  const editors = useCardEditors(board.id, card.id);

  const schema = z.object({
    title: z.string().trim().min(1, t('validation.nameRequired')).max(300, t('validation.nameTooLong')),
    description: z.string().max(20000),
    priority: z.string(),
    assigneeId: z.string(),
    deadline: z.string(),
    labelIds: z.array(z.string()),
    custom: z.record(z.string(), z.string()),
  });
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: toFormValues(card, board) });
  const dirty = form.formState.isDirty;
  const remote = card.version !== base.version;

  useEffect(() => {
    if (!remote || dirty) return;
    setBase(card);
    form.reset(toFormValues(card, board));
  }, [remote, dirty, card, board, form]);

  const apply = (updated: Card) => {
    client.setQueryData(['card', updated.id], updated);
    if (updated.columnId)
      client.setQueryData<ColumnCards>(['column-cards', updated.columnId], (data) =>
        data ? patchCard(data, updated.id, updated) : data,
      );
    void client.invalidateQueries({ queryKey: ['search', board.id] });
    void client.invalidateQueries({ queryKey: ['card-activity', updated.id] });
    setBase(updated);
    form.reset(toFormValues(updated, board));
  };

  const save = useMutation({
    mutationFn: ({ patch, version }: { patch: CardPatch; version: number }) =>
      unwrap(api.PATCH('/api/cards/{id}', { params: { path: { id: card.id } }, body: { version, ...patch } as never })),
    onSuccess: (updated) => {
      apply(updated);
      setConflict(null);
      toast.show(t('card.saved'));
    },
    onError: (error, { patch }) => {
      if (error instanceof ApiError && error.code === 'CARD_CONFLICT') {
        const theirs = (error.details as { current: Card }).current;
        client.setQueryData(['card', theirs.id], theirs);
        setConflict({ theirs, mine: patch });
        return;
      }
      toast.show(error instanceof ApiError && error.status === 0 ? t('error.network') : t('error.generic'), 'error');
    },
  });

  const remove = useMutation({
    mutationFn: () => unwrapEmpty(api.DELETE('/api/cards/{id}', { params: { path: { id: card.id } } })),
    onSuccess: () => {
      if (card.columnId) {
        client.setQueryData<ColumnCards>(['column-cards', card.columnId], (data) =>
          data ? removeCard(data, card.id) : data,
        );
        client.setQueryData<BoardDetail>(['board', board.id], (current) =>
          current ? adjustCount(current, card.columnId as string, -1) : current,
        );
      }
      void client.invalidateQueries({ queryKey: ['search', board.id] });
      toast.show(t('card.deleted'));
      onClose();
    },
    onError: () => toast.show(t('error.generic'), 'error'),
  });

  const lifecycle = useMutation({
    mutationFn: (action: 'archive' | 'restore') =>
      unwrap(
        api.POST(action === 'archive' ? '/api/cards/{id}/archive' : '/api/cards/{id}/restore', {
          params: { path: { id: card.id } },
        }),
      ),
    onSuccess: (updated, action) => {
      client.setQueryData(['card', updated.id], updated);
      void client.invalidateQueries({ queryKey: ['column-cards'] });
      void client.invalidateQueries({ queryKey: ['board', board.id] });
      void client.invalidateQueries({ queryKey: ['search', board.id] });
      void client.invalidateQueries({ queryKey: ['card-activity', updated.id] });
      setBase(updated);
      form.reset(toFormValues(updated, board));
      toast.show(
        t(action === 'archive' ? 'card.archived' : 'card.restored'),
        'info',
        action === 'archive' ? { undo: () => lifecycle.mutate('restore') } : {},
      );
    },
    onError: (error) =>
      toast.show(
        error instanceof ApiError && error.code === 'WIP_LIMIT_REACHED'
          ? t('toast.wipFull', { column: '' })
          : t('error.generic'),
        'error',
      ),
  });

  const submit = form.handleSubmit((values) => {
    const patch = diffToPatch(base, values, board);
    if (isEmptyPatch(patch)) return;
    save.mutate({ patch, version: base.version });
  });

  const takeTheirs = () => {
    if (!conflict) return;
    apply(conflict.theirs);
    setConflict(null);
  };
  const overwrite = () => {
    if (!conflict) return;
    save.mutate({ patch: conflict.mine, version: conflict.theirs.version });
  };

  const errors = form.formState.errors;
  const labelIds = form.watch('labelIds');

  return (
    <div className="panel__body">
      <Glass as="div" size="sm" className="panel__bar">
        <div className="tabs" role="tablist">
          {(['details', 'comments', 'checklist', 'dependencies', 'history'] as const).map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              className="tabs__tab"
              onClick={() => setTab(name)}
            >
              {t(
                name === 'details'
                  ? 'card.details'
                  : name === 'history'
                    ? 'card.history'
                    : name === 'checklist'
                      ? 'checklist.title'
                      : name === 'comments'
                        ? 'comments.title'
                        : 'deps.title',
              )}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t('card.close')}>
          <X size={18} aria-hidden="true" />
        </button>
      </Glass>

      <div className="panel__scroll">
        {editors.length > 0 && (
          <p className="presence-note" role="status">
            {t('presence.editingCard', { name: editors.map((user) => user.name).join(', ') })}
          </p>
        )}
        {tab === 'comments' && <CommentsTab board={board} cardId={card.id} canWrite={canEdit} />}
        {tab === 'checklist' && <ChecklistTab card={card} canEdit={canEdit} />}
        {tab === 'dependencies' && <DependenciesTab board={board} card={card} canEdit={canEdit} />}

        {tab === 'history' && (
          <HistoryList
            board={board}
            items={activity.data?.pages.flatMap((page) => page.items) ?? []}
            hasMore={!!activity.hasNextPage}
            loadingMore={activity.isFetchingNextPage}
            onLoadMore={() => void activity.fetchNextPage()}
          />
        )}

        {tab === 'details' && (
          <form onSubmit={submit} noValidate className="panel__form">
            {!writer && <p className="hint">{t('card.readOnly')}</p>}
            {writer && card.archivedAt && <p className="hint">{t('card.archivedNotice')}</p>}
            {remote && dirty && (
              <div className="form-alert" role="alert">
                <AlertTriangle size={16} aria-hidden="true" /> {t('card.changedRemotely')}{' '}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setBase(card);
                    form.reset(toFormValues(card, board));
                  }}
                >
                  {t('card.showTheirs')}
                </button>
              </div>
            )}
            <div className="field">
              <label htmlFor="card-title">{t('card.fieldTitle')}</label>
              <textarea
                id="card-title"
                className="input input--area input--title"
                rows={1}
                disabled={!canEdit}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.preventDefault();
                }}
                aria-invalid={errors.title ? 'true' : 'false'}
                {...form.register('title')}
              />
              <span className="field__error">{errors.title?.message}</span>
            </div>
            <div className="field">
              <label htmlFor="card-description">{t('card.description')}</label>
              <textarea
                id="card-description"
                className="input input--area"
                rows={5}
                disabled={!canEdit}
                {...form.register('description')}
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="card-priority">{t('card.priority')}</label>
                <select id="card-priority" className="select" disabled={!canEdit} {...form.register('priority')}>
                  {(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const).map((value) => (
                    <option key={value} value={value}>
                      {t(`priority.${value}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="card-assignee">{t('card.assignee')}</label>
                <select id="card-assignee" className="select" disabled={!canEdit} {...form.register('assigneeId')}>
                  <option value="">{t('card.unassigned')}</option>
                  {board.members.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="card-deadline">{t('card.deadline')}</label>
              <input
                id="card-deadline"
                type="datetime-local"
                className="input"
                disabled={!canEdit}
                {...form.register('deadline')}
              />
            </div>
            {board.labels.length > 0 && (
              <fieldset className="facet">
                <legend>{t('card.labels')}</legend>
                <div className="chips">
                  {board.labels.map((label) => {
                    const on = labelIds.includes(label.id);
                    return (
                      <label
                        key={label.id}
                        className={`chip${on ? ' chip--on' : ''}`}
                        style={{ borderColor: label.color }}
                      >
                        <input
                          type="checkbox"
                          className="visually-hidden"
                          checked={on}
                          disabled={!canEdit}
                          onChange={() =>
                            form.setValue(
                              'labelIds',
                              on ? labelIds.filter((id) => id !== label.id) : [...labelIds, label.id],
                              { shouldDirty: true },
                            )
                          }
                        />
                        <span className="ct__dot" style={{ background: label.color }} />
                        {label.name}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}
            {board.customFields.length > 0 && (
              <fieldset className="facet">
                <legend>{t('card.customFields')}</legend>
                {board.customFields.map((field) => (
                  <div className="field" key={field.id}>
                    <label htmlFor={`cf-${field.key}`}>{field.name}</label>
                    {field.type === 'SELECT' ? (
                      <select
                        id={`cf-${field.key}`}
                        className="select"
                        disabled={!canEdit}
                        {...form.register(`custom.${field.key}`)}
                      >
                        <option value="">{t('card.pickNone')}</option>
                        {(field.options ?? []).map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={`cf-${field.key}`}
                        className="input"
                        type={field.type === 'NUMBER' ? 'number' : field.type === 'DATE' ? 'date' : 'text'}
                        step={field.type === 'NUMBER' ? 'any' : undefined}
                        disabled={!canEdit}
                        {...form.register(`custom.${field.key}`)}
                      />
                    )}
                  </div>
                ))}
              </fieldset>
            )}
            {writer && (
              <div className="panel__actions">
                <button
                  type="button"
                  className="btn"
                  disabled={lifecycle.isPending}
                  onClick={() => lifecycle.mutate(card.archivedAt ? 'restore' : 'archive')}
                >
                  {card.archivedAt ? (
                    <ArchiveRestore size={16} aria-hidden="true" />
                  ) : (
                    <Archive size={16} aria-hidden="true" />
                  )}
                  <span>{card.archivedAt ? t('card.restore') : t('card.archive')}</span>
                </button>
                <button type="button" className="btn btn--danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={16} aria-hidden="true" />
                  <span>{t('card.delete')}</span>
                </button>
                <span className="panel__spacer" />
                <button
                  type="button"
                  className="btn"
                  disabled={!dirty}
                  onClick={() => form.reset(toFormValues(base, board))}
                >
                  {t('card.discard')}
                </button>
                <button type="submit" className="btn btn--primary" disabled={!dirty || save.isPending}>
                  {save.isPending ? t('card.saving') : t('card.save')}
                </button>
              </div>
            )}
          </form>
        )}
      </div>

      {conflict && (
        <ConflictDialog
          board={board}
          open
          base={base}
          theirs={conflict.theirs}
          mine={conflict.mine}
          busy={save.isPending}
          onTakeTheirs={takeTheirs}
          onOverwrite={overwrite}
          onClose={() => setConflict(null)}
        />
      )}
      <Dialog open={confirmDelete} title={t('card.delete')} onClose={() => setConfirmDelete(false)}>
        <p>{t('card.deleteConfirm')}</p>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn--danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {t('card.delete')}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
