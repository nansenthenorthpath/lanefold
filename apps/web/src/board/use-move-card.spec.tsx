import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/Toast';
import { I18nProvider } from '../i18n/i18n';
import { makeCard } from '../test/factories';
import { flatten, type BoardDetail, type Column, type ColumnCards } from './board-cache';
import { useMoveCard } from './use-board-mutations';

const post = vi.hoisted(() => vi.fn());
vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return { ...actual, api: { POST: post, GET: vi.fn() } };
});

const column = (id: string, name: string, extra: Partial<Column> = {}) =>
  ({ id, name, wipLimit: null, cardCount: 0, isDone: false, position: id, ...extra }) as Column;

const columns = [column('todo', 'To do'), column('doing', 'Doing', { wipLimit: 1, cardCount: 1 })];
const page = (...cards: ReturnType<typeof makeCard>[]): ColumnCards => ({
  pages: [{ items: cards, nextCursor: null }],
  pageParams: [undefined],
});

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const a = makeCard({ id: 'a', title: 'Alpha', columnId: 'todo', position: 'a' });
  const b = makeCard({ id: 'b', title: 'Beta', columnId: 'todo', position: 'b' });
  const c = makeCard({ id: 'c', title: 'Gamma', columnId: 'doing', position: 'a' });
  client.setQueryData(['column-cards', 'todo'], page(a, b));
  client.setQueryData(['column-cards', 'doing'], page(c));
  client.setQueryData(['board', 'board'], { id: 'board', columns } as unknown as BoardDetail);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    </I18nProvider>
  );
  const hook = renderHook(() => useMoveCard('board', columns, () => undefined), { wrapper });
  const ids = (columnId: string) =>
    flatten(client.getQueryData<ColumnCards>(['column-cards', columnId])).map((card) => card.id);
  return { client, hook, a, b, c, ids };
}

const ok = (card: ReturnType<typeof makeCard>, columnId: string) => ({
  data: { ...card, columnId },
  response: new Response(null, { status: 200 }),
});
const rejected = (status: number, code: string) => ({
  error: { code, message: code },
  response: new Response(null, { status }),
});

describe('moving a card', () => {
  beforeEach(() => {
    post.mockReset();
    window.localStorage.setItem('lanefold.locale', 'en');
  });

  it('puts the card back where it was and shows an error toast when the server rejects the move', async () => {
    const { hook, a, ids } = setup();
    post.mockResolvedValueOnce(rejected(409, 'WIP_LIMIT_REACHED'));
    await act(async () => {
      hook.result.current.mutate({ card: a, toColumnId: 'doing', afterId: 'c' });
    });
    await waitFor(() => expect(hook.result.current.isError).toBe(true));
    expect(ids('todo')).toEqual(['a', 'b']);
    expect(ids('doing')).toEqual(['c']);
    expect(await screen.findByRole('alert')).toHaveTextContent('Doing');
  });

  it('undoes several moves in reverse order with Ctrl+Z', async () => {
    const { hook, a, b, ids } = setup();
    post.mockImplementation(
      async (_path: string, init: { params: { path: { id: string } }; body: { columnId: string } }) =>
        ok(init.params.path.id === 'a' ? a : b, init.body.columnId),
    );
    await act(async () => hook.result.current.mutate({ card: a, toColumnId: 'doing', afterId: null }));
    await waitFor(() => expect(ids('todo')).toEqual(['b']));
    await act(async () => hook.result.current.mutate({ card: b, toColumnId: 'doing', afterId: null }));
    await waitFor(() => expect(ids('todo')).toEqual([]));
    expect(post).toHaveBeenCalledTimes(2);

    await userEvent.keyboard('{Control>}z{/Control}');
    await waitFor(() => expect(ids('todo')).toEqual(['b']));
    expect(post).toHaveBeenLastCalledWith(
      '/api/cards/{id}/move',
      expect.objectContaining({ params: { path: { id: 'b' } } }),
    );

    await userEvent.keyboard('{Meta>}z{/Meta}');
    await waitFor(() => expect(ids('todo')).toEqual(['a', 'b']));
    expect(post).toHaveBeenLastCalledWith(
      '/api/cards/{id}/move',
      expect.objectContaining({ params: { path: { id: 'a' } } }),
    );
  });

  it('explains why an undo is impossible when the column became full', async () => {
    const { hook, a, ids } = setup();
    post.mockResolvedValueOnce(ok(a, 'doing'));
    await act(async () => hook.result.current.mutate({ card: a, toColumnId: 'doing', afterId: null }));
    await waitFor(() => expect(ids('doing')).toEqual(['a', 'c']));
    post.mockResolvedValueOnce(rejected(409, 'WIP_LIMIT_REACHED'));
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not undo the move of «Alpha»');
    expect(ids('doing')).toEqual(['a', 'c']);
  });

  it('skips the undo when the card was moved elsewhere in the meantime', async () => {
    const { hook, a, client } = setup();
    post.mockResolvedValueOnce(ok(a, 'doing'));
    await act(async () => hook.result.current.mutate({ card: a, toColumnId: 'doing', afterId: null }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    client.setQueryData(['column-cards', 'doing'], page(makeCard({ id: 'c', columnId: 'doing' })));
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(await screen.findByRole('alert')).toHaveTextContent('was changed since the move');
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('leaves Ctrl+Z to the browser while typing in a field', async () => {
    const { hook, a } = setup();
    post.mockResolvedValueOnce(ok(a, 'doing'));
    await act(async () => hook.result.current.mutate({ card: a, toColumnId: 'doing', afterId: null }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(post).toHaveBeenCalledTimes(1);
    input.remove();
  });
});
