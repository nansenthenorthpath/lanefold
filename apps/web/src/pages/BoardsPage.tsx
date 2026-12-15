import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutGrid, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { api, unwrap } from '../api/client';
import { Dialog } from '../components/Dialog';
import { Skeleton } from '../components/Skeleton';
import { ErrorState, State } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';

export function roleLabelKey(role: string) {
  return role === 'OWNER' ? 'common.owner' : role === 'EDITOR' ? 'common.editor' : 'common.viewer';
}

export function BoardsPage() {
  const { t } = useI18n();
  const [creating, setCreating] = useState(false);
  const boards = useQuery({ queryKey: ['boards'], queryFn: () => unwrap(api.GET('/api/boards')) });

  const newBoard = (
    <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
      <Plus size={16} aria-hidden="true" />
      <span>{t('boards.new')}</span>
    </button>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('boards.title')}</h1>
          <p>{t('boards.subtitle')}</p>
        </div>
        {newBoard}
      </div>

      {boards.isPending && (
        <div className="grid" role="status" aria-label={t('common.loading')}>
          {[0, 1, 2].map((index) => (
            <div key={index} className="card board-tile">
              <Skeleton width="60%" height={20} />
              <Skeleton width="30%" />
              <Skeleton width="40%" />
            </div>
          ))}
        </div>
      )}
      {boards.isError && (
        <ErrorState title={t('boards.error.title')} error={boards.error} onRetry={() => void boards.refetch()} />
      )}
      {boards.data && boards.data.length === 0 && (
        <State icon={LayoutGrid} title={t('boards.empty.title')} body={t('boards.empty.body')} action={newBoard} />
      )}
      {boards.data && boards.data.length > 0 && (
        <div className="grid">
          {boards.data.map((board) => (
            <Link key={board.id} to={`/boards/${board.id}`} className="card board-tile">
              <h2>{board.name}</h2>
              <div className="board-tile__meta">
                <span className="badge">{t(roleLabelKey(board.role))}</span>
                <span>{t('boards.members', { count: board.memberCount })}</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <CreateBoardDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function CreateBoardDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const schema = z.object({
    name: z.string().trim().min(1, t('validation.nameRequired')).max(120, t('validation.nameTooLong')),
  });
  const form = useForm<{ name: string }>({ resolver: zodResolver(schema), defaultValues: { name: '' } });

  const create = useMutation({
    mutationFn: (values: { name: string }) => unwrap(api.POST('/api/boards', { body: values })),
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
        {create.isError && (
          <div className="form-alert" role="alert">
            {t('error.generic')}
          </div>
        )}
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
