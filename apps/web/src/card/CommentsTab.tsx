import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { Schemas } from '@lanefold/api-types';
import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { api, unwrap, unwrapEmpty } from '../api/client';
import { ApiError } from '../api/errors';
import type { BoardDetail } from '../board/board-cache';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';
import { activeMention, filterMembers, fromWire, insertMention, splitBody, toWire, type Member } from './mentions';
import { useSession } from '../auth/auth-store';

export type Comment = Schemas['CommentDto'];
type Page = Schemas['CommentPageDto'];
type Pages = InfiniteData<Page, string | undefined>;

export const commentsKey = (cardId: string) => ['comments', cardId];

export function useComments(cardId: string) {
  return useInfiniteQuery<Page, Error, Pages, string[], string | undefined>({
    queryKey: commentsKey(cardId),
    initialPageParam: undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/cards/{id}/comments', {
          params: { path: { id: cardId }, query: { limit: 50, ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 30_000,
  });
}

export function CommentsTab({ board, cardId, canWrite }: { board: BoardDetail; cardId: string; canWrite: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const { user } = useSession();
  const query = useComments(cardId);
  const members: Member[] = board.members.map((member) => ({ userId: member.userId, name: member.name }));
  const comments = query.data?.pages.flatMap((page) => page.items) ?? [];
  const [editing, setEditing] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const failed = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'COMMENT_EDIT_EXPIRED')
      toast.show(t('comments.editExpired'), 'error');
    else if (error instanceof ApiError && error.code === 'MENTION_INVALID')
      toast.show(t('comments.mentionInvalid'), 'error');
    else toast.show(error instanceof ApiError && error.status === 0 ? t('error.network') : t('error.generic'), 'error');
  };

  const append = (comment: Comment) =>
    client.setQueryData<Pages>(commentsKey(cardId), (data) => {
      if (!data) return data;
      const last = data.pages.length - 1;
      if (data.pages.some((page) => page.items.some((item) => item.id === comment.id))) return data;
      return {
        ...data,
        pages: data.pages.map((page, index) => (index === last ? { ...page, items: [...page.items, comment] } : page)),
      };
    });
  const replace = (comment: Comment) =>
    client.setQueryData<Pages>(commentsKey(cardId), (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.map((item) => (item.id === comment.id ? comment : item)),
            })),
          }
        : data,
    );

  const create = useMutation({
    mutationFn: (body: string) =>
      unwrap(api.POST('/api/cards/{id}/comments', { params: { path: { id: cardId } }, body: { body } })),
    onSuccess: append,
    onError: failed,
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      unwrap(api.PATCH('/api/comments/{id}', { params: { path: { id } }, body: { body } })),
    onSuccess: (comment) => {
      replace(comment);
      setEditing(null);
    },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: (id: string) => unwrapEmpty(api.DELETE('/api/comments/{id}', { params: { path: { id } } })),
    onSuccess: (_result, id) =>
      client.setQueryData<Pages>(commentsKey(cardId), (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => ({ ...page, items: page.items.filter((item) => item.id !== id) })),
            }
          : data,
      ),
    onError: failed,
  });

  return (
    <div className="comments">
      {query.isPending && <p className="column__note">{t('common.loading')}</p>}
      {query.isError && (
        <button type="button" className="btn" onClick={() => void query.refetch()}>
          {t('common.retry')}
        </button>
      )}
      {query.isSuccess && comments.length === 0 && <p className="column__note">{t('comments.empty')}</p>}
      <ol className="comments__list">
        {comments.map((comment) => {
          const mine = comment.authorId !== null && comment.authorId === user?.id;
          const editable = mine && now <= new Date(comment.editableUntil).getTime();
          const canDelete = board.role === 'OWNER' || mine;
          return (
            <li key={comment.id} className="comment">
              <header className="comment__head">
                <strong>{comment.systemLabel ?? comment.authorName ?? t('history.someone')}</strong>
                <time dateTime={comment.createdAt}>
                  {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
                    new Date(comment.createdAt),
                  )}
                </time>
                {comment.editedAt && <span className="comment__edited">{t('comments.edited')}</span>}
                <span className="topbar__spacer" />
                {canWrite && editable && editing !== comment.id && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t('comments.edit')}
                    onClick={() => setEditing(comment.id)}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </button>
                )}
                {canWrite && canDelete && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t('comments.delete')}
                    onClick={() => remove.mutate(comment.id)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                )}
              </header>
              {editing === comment.id ? (
                <Composer
                  members={members}
                  initial={fromWire(comment.body, members)}
                  submitLabel={t('comments.save')}
                  busy={update.isPending}
                  onSubmit={(body) => update.mutate({ id: comment.id, body })}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <p className="comment__body">
                  {splitBody(comment.body).map((segment, index) =>
                    segment.type === 'text' ? (
                      segment.value
                    ) : (
                      <span key={index} className="mention">
                        @
                        {members.find((member) => member.userId === segment.userId)?.name ??
                          t('comments.unknownPerson')}
                      </span>
                    ),
                  )}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {query.hasNextPage && (
        <button
          type="button"
          className="btn"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('comments.loadMore')}
        </button>
      )}
      {canWrite ? (
        <Composer
          members={members}
          initial={{ text: '', picked: [] }}
          submitLabel={t('comments.post')}
          busy={create.isPending}
          resetOnSubmit
          onSubmit={(body) => create.mutate(body)}
        />
      ) : (
        <p className="hint">{t('comments.readOnly')}</p>
      )}
    </div>
  );
}

interface ComposerProps {
  members: Member[];
  initial: { text: string; picked: Member[] };
  submitLabel: string;
  busy: boolean;
  resetOnSubmit?: boolean;
  onSubmit: (wireBody: string) => void;
  onCancel?: () => void;
}

function Composer({ members, initial, submitLabel, busy, resetOnSubmit, onSubmit, onCancel }: ComposerProps) {
  const { t } = useI18n();
  const [text, setText] = useState(initial.text);
  const [picked, setPicked] = useState<Member[]>(initial.picked);
  const [caret, setCaret] = useState(initial.text.length);
  const [highlight, setHighlight] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);

  const open = activeMention(text, caret);
  const options = open ? filterMembers(members, open.query) : [];

  const pick = (member: Member) => {
    if (!open) return;
    const next = insertMention(text, open.start, caret, member);
    setText(next.text);
    setPicked((current) => (current.some((entry) => entry.userId === member.userId) ? current : [...current, member]));
    setCaret(next.caret);
    window.setTimeout(() => {
      area.current?.focus();
      area.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (options.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setHighlight((current) => (current + 1) % options.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setHighlight((current) => (current - 1 + options.length) % options.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        pick(options[Math.min(highlight, options.length - 1)] as Member);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setCaret(0);
        return;
      }
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit();
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const body = toWire(text, picked).trim();
    if (!body) return;
    onSubmit(body);
    if (resetOnSubmit) {
      setText('');
      setPicked([]);
      setCaret(0);
    }
  };

  return (
    <form className="composer" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="comment-text">
        {t('comments.label')}
      </label>
      <div className="picker">
        <textarea
          id="comment-text"
          ref={area}
          className="input input--area"
          rows={3}
          maxLength={5000}
          value={text}
          placeholder={t('comments.placeholder')}
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls="mention-list"
          aria-autocomplete="list"
          onChange={(event) => {
            setText(event.target.value);
            setCaret(event.target.selectionStart);
            setHighlight(0);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
        />
        {options.length > 0 && (
          <ul id="mention-list" className="picker__list" role="listbox" aria-label={t('comments.mentionList')}>
            {options.map((member, index) => (
              <li key={member.userId} role="option" aria-selected={index === highlight}>
                <button
                  type="button"
                  className={`picker__option${index === highlight ? ' picker__option--active' : ''}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(member)}
                >
                  @{member.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="composer__actions">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        )}
        <button type="submit" className="btn btn--primary" disabled={busy || text.trim() === ''}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
