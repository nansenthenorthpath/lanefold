import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { ApiError } from '../api/errors';
import { authStore } from '../auth/auth-store';
import { renderPage } from '../test/render';
import { BoardPage } from './BoardPage';
import { BoardsPage } from './BoardsPage';
import { LoginPage } from './LoginPage';

const calls = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('../api/client', () => ({
  api: { GET: calls.get, POST: calls.post },
  unwrap: (request: Promise<unknown>) => request,
  clientId: 'test-client',
}));

beforeEach(() => {
  calls.get.mockReset();
  calls.post.mockReset();
  window.localStorage.setItem('lanefold.locale', 'en');
  authStore.signOut();
});

const summary = (overrides: Record<string, unknown> = {}) => ({
  id: 'b1',
  name: 'Roadmap',
  role: 'OWNER',
  memberCount: 3,
  columns: [
    { name: 'To do', cardCount: 4, wipLimit: null, isDone: false },
    { name: 'Done', cardCount: 2, wipLimit: null, isDone: true },
  ],
  cardCount: 6,
  wipAlert: false,
  lastActivityAt: null,
  ...overrides,
});

const signIn = () => authStore.signIn('token', { id: 'u1', email: 'o@lanefold.test', name: 'Olena' });

describe('login page', () => {
  it('asks for both fields before sending anything', async () => {
    renderPage(<LoginPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your e-mail')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(calls.post).not.toHaveBeenCalled();
  });

  it('shows a clear message for wrong credentials and keeps the form', async () => {
    calls.post.mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong e-mail or password'));
    renderPage(<LoginPage />);
    await userEvent.type(screen.getByLabelText('E-mail'), 'olena@lanefold.test');
    await userEvent.type(screen.getByLabelText('Password'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The e-mail or password is not correct.');
    expect(screen.getByLabelText('E-mail')).toHaveValue('olena@lanefold.test');
  });

  it('signs in and leaves the login page', async () => {
    calls.post.mockResolvedValue({ accessToken: 't', user: { id: '1', email: 'o@lanefold.test', name: 'Olena' } });
    renderPage(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<p>Home</p>} />
      </Routes>,
      '/login',
    );
    await userEvent.type(screen.getByLabelText('E-mail'), 'o@lanefold.test');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Home')).toBeInTheDocument();
    expect(authStore.token()).toBe('t');
  });

  it('switches to Ukrainian', async () => {
    renderPage(<LoginPage />);
    await userEvent.click(screen.getByRole('radio', { name: 'UK' }));
    expect(await screen.findByRole('heading', { name: 'Вхід до Lanefold' })).toBeInTheDocument();
  });
});

describe('boards page', () => {
  beforeEach(signIn);

  it('shows a loading state, then the boards with role and member count', async () => {
    calls.get.mockResolvedValue([summary()]);
    renderPage(<BoardsPage />);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Roadmap/ })).toHaveAttribute('href', '/boards/b1');
    expect(screen.getByText('Owner')).toBeInTheDocument();
    expect(screen.getByText('6 cards')).toBeInTheDocument();
    expect(screen.getByText('1 board')).toBeInTheDocument();
  });

  it('shows an empty state with a way to create a board', async () => {
    calls.get.mockResolvedValue([]);
    renderPage(<BoardsPage />);
    expect(await screen.findByRole('heading', { name: 'Create your first board' })).toBeInTheDocument();
    expect(screen.getByLabelText('Board name')).toHaveValue('My first board');
    expect(screen.getByRole('radio', { name: /Kanban/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Create board' })).toBeInTheDocument();
  });

  it('creates the first board from the chosen template', async () => {
    calls.get.mockResolvedValue([]);
    calls.post.mockResolvedValue({ id: 'b9', name: 'Bugs' });
    renderPage(<BoardsPage />);
    await userEvent.click(await screen.findByRole('radio', { name: /Bug triage/ }));
    await userEvent.clear(screen.getByLabelText('Board name'));
    await userEvent.type(screen.getByLabelText('Board name'), 'Bugs');
    await userEvent.click(screen.getByRole('button', { name: 'Create board' }));
    await waitFor(() => expect(calls.post).toHaveBeenCalledTimes(1));
    const [path, init] = calls.post.mock.calls[0] as [string, { body: { name: string; columns: { name: string }[] } }];
    expect(path).toBe('/api/boards');
    expect(init.body.name).toBe('Bugs');
    expect(init.body.columns.map((column) => column.name)).toEqual([
      'New',
      'Investigating',
      'Fixing',
      'Verify',
      'Closed',
    ]);
  });

  it('sends no columns for the blank template so the server defaults apply', async () => {
    calls.get.mockResolvedValue([]);
    calls.post.mockResolvedValue({ id: 'b9', name: 'Empty' });
    renderPage(<BoardsPage />);
    await userEvent.click(await screen.findByRole('radio', { name: /Blank/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create board' }));
    await waitFor(() => expect(calls.post).toHaveBeenCalledTimes(1));
    expect((calls.post.mock.calls[0] as [string, { body: { columns?: unknown } }])[1].body.columns).toBeUndefined();
  });

  it('shows an error state and retries', async () => {
    calls.get.mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'down'));
    calls.get.mockResolvedValueOnce([summary({ name: 'Back again', role: 'VIEWER' })]);
    renderPage(<BoardsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Back again')).toBeInTheDocument();
  });

  it('uses Ukrainian plural forms for the board and card counts', async () => {
    window.localStorage.setItem('lanefold.locale', 'uk');
    calls.get.mockResolvedValue([
      summary({ name: 'Дошка', role: 'EDITOR', cardCount: 22 }),
      summary({ id: 'b2', name: 'Друга', cardCount: 5 }),
    ]);
    renderPage(<BoardsPage />);
    expect(await screen.findByText('2 дошки')).toBeInTheDocument();
    expect(screen.getByText('22 картки')).toBeInTheDocument();
    expect(screen.getByText('5 карток')).toBeInTheDocument();
    expect(screen.getByText('Редактор')).toBeInTheDocument();
  });

  it('validates the name of a new board', async () => {
    calls.get.mockResolvedValue([summary()]);
    renderPage(<BoardsPage />);
    await userEvent.click((await screen.findAllByRole('button', { name: 'New board' }))[0] as HTMLElement);
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Enter a name')).toBeInTheDocument();
    expect(calls.post).not.toHaveBeenCalled();
  });
});

describe('board page', () => {
  const renderBoard = () =>
    renderPage(
      <Routes>
        <Route path="/boards/:boardId" element={<BoardPage />} />
      </Routes>,
      '/boards/abc',
    );

  it('shows the 403 page when the user is not a member', async () => {
    calls.get.mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'no'));
    renderBoard();
    expect(await screen.findByRole('heading', { name: 'No access to this board' })).toBeInTheDocument();
  });

  it('shows the 404 page when the board does not exist', async () => {
    calls.get.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'no'));
    renderBoard();
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('shows columns with their WIP usage', async () => {
    calls.get.mockImplementation((path: string) =>
      Promise.resolve(path.includes('/cards') ? { items: [], nextCursor: null } : board),
    );
    const board = {
      id: 'abc',
      name: 'Roadmap',
      role: 'OWNER',
      columns: [
        { id: 'c1', name: 'Doing', position: 'M', wipLimit: 5, cardCount: 4, isDone: false },
        { id: 'c2', name: 'Backlog', position: 'T', wipLimit: null, cardCount: 12, isDone: false },
      ],
      members: [],
      labels: [],
      customFields: [],
    };
    renderBoard();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Roadmap' })).toBeInTheDocument());
    expect(screen.getByText('4 / 5')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
  });
});
