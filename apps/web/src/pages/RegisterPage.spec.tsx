import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { ApiError } from '../api/errors';
import { authStore } from '../auth/auth-store';
import { renderPage } from '../test/render';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';

const calls = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('../api/client', () => ({
  api: { GET: calls.get, POST: calls.post },
  unwrap: (request: Promise<unknown>) => request,
  clientId: 'test-client',
}));

beforeEach(() => {
  calls.get.mockReset();
  calls.post.mockReset();
  calls.get.mockResolvedValue({ enabled: false, accounts: [] });
  window.localStorage.setItem('lanefold.locale', 'en');
  authStore.signOut();
});

function Where() {
  const location = useLocation();
  const state = location.state as { email: string; cooldown: number };
  return <p data-testid="where">{`${location.pathname} ${state.email} ${state.cooldown}`}</p>;
}

const fill = async (overrides: { name?: string; email?: string; password?: string } = {}) => {
  await userEvent.type(screen.getByLabelText('Name'), overrides.name ?? 'Nadia Kovalenko');
  await userEvent.type(screen.getByLabelText('E-mail'), overrides.email ?? 'Nadia@Example.com');
  await userEvent.type(
    screen.getByLabelText('Password', { selector: 'input' }),
    overrides.password ?? 'Correct-Horse-7',
  );
};

describe('register page', () => {
  it('asks for every field and sends nothing while they are empty', async () => {
    renderPage(<RegisterPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Enter your name')).toBeInTheDocument();
    expect(screen.getByText('Enter your e-mail')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(calls.post).not.toHaveBeenCalled();
  });

  it('shows which password rules are met as the person types', async () => {
    renderPage(<RegisterPage />);
    const password = screen.getByLabelText('Password', { selector: 'input' });
    const item = (label: string) => screen.getByText(label).closest('li');
    expect(item('A digit')).not.toHaveClass('is-met');
    await userEvent.type(password, 'abc1');
    expect(item('A digit')).toHaveClass('is-met');
    expect(item('A lower case letter')).toHaveClass('is-met');
    expect(item('An upper case letter')).not.toHaveClass('is-met');
    expect(item('10 or more characters')).not.toHaveClass('is-met');
  });

  it('can reveal the password and hide it again', async () => {
    renderPage(<RegisterPage />);
    const field = screen.getByLabelText('Password', { selector: 'input' });
    expect(field).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(field).toHaveAttribute('type', 'text');
    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(field).toHaveAttribute('type', 'password');
  });

  it('sends the form with the language and time zone, then moves to the code screen', async () => {
    calls.post.mockResolvedValue({ status: 'verification_sent', cooldownSeconds: 60 });
    renderPage(
      <Routes>
        <Route path="/" element={<RegisterPage />} />
        <Route path="/verify-email" element={<Where />} />
      </Routes>,
    );
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/verify-email nadia@example.com 60');
    const [path, init] = calls.post.mock.calls[0] as [string, { body: Record<string, string> }];
    expect(path).toBe('/api/auth/register');
    expect(init.body).toMatchObject({ name: 'Nadia Kovalenko', email: 'nadia@example.com', locale: 'en' });
    expect(init.body.timeZone).toBeTruthy();
  });

  it('shows the server password rule on the field and as a toast', async () => {
    calls.post.mockRejectedValue(
      new ApiError(400, 'VALIDATION_FAILED', 'The request is not valid', [
        { field: 'password', messages: ['passwordContainsEmail'] },
      ]),
    );
    renderPage(<RegisterPage />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('The password should not contain your e-mail name')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not create the account');
    expect(screen.getByLabelText('Name')).toHaveValue('Nadia Kovalenko');
  });

  it.each([
    [429, 'Too many attempts'],
    [0, 'Cannot reach the server'],
    [500, 'Something went wrong'],
  ])('tells the person what happened on a %s answer', async (status, text) => {
    calls.post.mockRejectedValue(new ApiError(status, 'X', 'x'));
    renderPage(<RegisterPage />);
    await fill();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  });

  it('keeps the language switch working', async () => {
    renderPage(<RegisterPage />);
    await userEvent.click(screen.getByRole('radio', { name: 'UK' }));
    expect(await screen.findByRole('button', { name: 'Створити обліковий запис' })).toBeInTheDocument();
  });

  it('links to sign in and back', async () => {
    renderPage(
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<LoginPage />} />
      </Routes>,
      '/register',
    );
    await userEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Sign in to Lanefold' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Create an account' }));
    expect(await screen.findByRole('heading', { name: 'Create your Lanefold account' })).toBeInTheDocument();
  });
});

describe('sign-in with an unconfirmed address', () => {
  it('explains it and offers a new link', async () => {
    calls.post.mockRejectedValueOnce(new ApiError(403, 'EMAIL_NOT_VERIFIED', 'Confirm your e-mail before signing in'));
    renderPage(<LoginPage />);
    await userEvent.type(screen.getByLabelText('E-mail'), 'Nadia@Example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'Correct-Horse-7');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const notice = (await screen.findAllByRole('alert')).find((node) => node.classList.contains('auth__notice'));
    expect(notice).toHaveTextContent('nadia@example.com is not confirmed yet');
    expect(screen.getByRole('button', { name: 'Enter the code' })).toBeInTheDocument();
    calls.post.mockResolvedValueOnce({ status: 'verification_sent', cooldownSeconds: 60 });
    await userEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() =>
      expect(calls.post).toHaveBeenLastCalledWith('/api/auth/resend-verification', {
        body: { email: 'nadia@example.com' },
      }),
    );
  });

  it('offers registration from the sign-in page', () => {
    renderPage(<LoginPage />);
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/register');
  });
});
