import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '../test/render';
import { SavedFilters } from './SavedFilters';
import { EMPTY_STATE, type SearchState } from './search-state';

const calls = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return { ...actual, api: { GET: calls.get, POST: calls.post, PATCH: calls.patch, DELETE: calls.del } };
});

const saved = (id: string, name: string, query: Record<string, string>) => ({
  id,
  boardId: 'b',
  name,
  query,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});
const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });

describe('saved filters', () => {
  beforeEach(() => {
    Object.values(calls).forEach((fn) => fn.mockReset());
    window.localStorage.setItem('lanefold.locale', 'en');
  });

  it('applies a saved filter to the search state', async () => {
    calls.get.mockResolvedValue(ok([saved('1', 'Urgent', { priority: 'URGENT,HIGH', q: 'login' })]));
    const onApply = vi.fn();
    renderPage(<SavedFilters boardId="b" state={{ ...EMPTY_STATE, view: 'list' }} onApply={onApply} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Urgent' }));
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'login', priority: ['URGENT', 'HIGH'], view: 'list' }),
    );
  });

  it('saves the current filters under a name and only when something is filtered', async () => {
    calls.get.mockResolvedValue(ok([]));
    calls.post.mockResolvedValue(ok(saved('2', 'Mine', { priority: 'HIGH' })));
    const state: SearchState = { ...EMPTY_STATE, priority: ['HIGH'] };
    const { unmount } = renderPage(<SavedFilters boardId="b" state={EMPTY_STATE} onApply={vi.fn()} />);
    expect(await screen.findByRole('textbox', { name: 'Name for the current filters' })).toBeDisabled();
    unmount();

    renderPage(<SavedFilters boardId="b" state={state} onApply={vi.fn()} />);
    await userEvent.type(await screen.findByRole('textbox', { name: 'Name for the current filters' }), 'Mine');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls.post).toHaveBeenCalledWith(
        '/api/boards/{boardId}/saved-filters',
        expect.objectContaining({ body: { name: 'Mine', query: { priority: 'HIGH' } } }),
      ),
    );
  });

  it('renames and deletes a saved filter', async () => {
    calls.get.mockResolvedValue(ok([saved('1', 'Old', { q: 'x' })]));
    calls.patch.mockResolvedValue(ok(saved('1', 'New', { q: 'x' })));
    calls.del.mockResolvedValue({ response: new Response(null, { status: 204 }) });
    renderPage(<SavedFilters boardId="b" state={EMPTY_STATE} onApply={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Rename' }));
    const input = screen.getByRole('textbox', { name: 'Rename' });
    await userEvent.clear(input);
    await userEvent.type(input, 'New{Enter}');
    await waitFor(() =>
      expect(calls.patch).toHaveBeenCalledWith(
        '/api/saved-filters/{id}',
        expect.objectContaining({ body: { name: 'New' } }),
      ),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Delete «Old»' }));
    await waitFor(() => expect(calls.del).toHaveBeenCalledWith('/api/saved-filters/{id}', expect.anything()));
  });
});
