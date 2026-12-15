import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { ApiError } from '../api/errors';
import { authStore } from '../auth/auth-store';
import { renderPage } from '../test/render';
import { LoginPage } from './LoginPage';
import { VerifyEmailPage } from './VerifyEmailPage';

const calls = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('../api/client', () => ({
  api: { GET: calls.get, POST: calls.post },
  unwrap: (request: Promise<unknown>) => request,
  clientId: 'test-client',
}));

const config = (mailPreview: boolean) => {
  calls.get.mockImplementation((path: string) =>
    Promise.resolve(path === '/api/auth/config' ? { mailPreview } : { enabled: false, accounts: [] }),
  );
};

beforeEach(() => {
  calls.get.mockReset();
  calls.post.mockReset();
  config(false);
  window.localStorage.setItem('lanefold.locale', 'en');
  authStore.signOut();
});

const page = (state: Record<string, unknown> | null = { email: 'nadia@example.com', cooldown: 60 }) => {
  const route = { pathname: '/verify-email', state };
  return renderPage(
    <Routes>
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/login" element={<LoginPage />} />
    </Routes>,
    route as unknown as string,
  );
};

const type = async (code: string) => {
  await userEvent.type(screen.getByLabelText('6 digit code'), code);
  await userEvent.click(screen.getByRole('button', { name: 'Confirm e-mail' }));
};

describe('code screen', () => {
  it('asks for the code of the address and verifies it, then leads to sign in', async () => {
    calls.post.mockResolvedValue({ status: 'verified' });
    page();
    expect(await screen.findByText(/nadia@example\.com/)).toBeInTheDocument();
    await type('042517');
    expect(await screen.findByRole('heading', { name: 'E-mail confirmed' })).toBeInTheDocument();
    expect(calls.post).toHaveBeenCalledWith('/api/auth/verify-email', {
      body: { email: 'nadia@example.com', code: '042517' },
    });
    await userEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Sign in to Lanefold' })).toBeInTheDocument();
  });

  it('refuses a code that is not six digits without calling the server', async () => {
    page();
    await type('12ab');
    expect(await screen.findByText('The code is 6 digits')).toBeInTheDocument();
    expect(calls.post).not.toHaveBeenCalled();
  });

  it('says a wrong code is wrong, on the field and as a toast, and keeps the screen', async () => {
    calls.post.mockRejectedValue(new ApiError(400, 'VERIFICATION_CODE_INVALID', 'no'));
    page();
    await type('111111');
    expect(await screen.findByRole('alert')).toHaveTextContent('This code is not right');
    expect(screen.getByLabelText('6 digit code')).toBeInTheDocument();
  });

  it('explains an expired code and offers a new one', async () => {
    calls.post.mockRejectedValueOnce(new ApiError(410, 'VERIFICATION_CODE_EXPIRED', 'old'));
    page();
    await type('111111');
    expect(await screen.findByRole('heading', { name: 'This code has expired' })).toBeInTheDocument();
    expect(screen.queryByLabelText('6 digit code')).not.toBeInTheDocument();
    calls.post.mockResolvedValueOnce({ status: 'verification_sent', cooldownSeconds: 60 });
    await userEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() =>
      expect(calls.post).toHaveBeenLastCalledWith('/api/auth/resend-verification', {
        body: { email: 'nadia@example.com' },
      }),
    );
    expect(await screen.findByLabelText('6 digit code')).toBeInTheDocument();
  });

  it('explains a blocked code after too many wrong guesses', async () => {
    calls.post.mockRejectedValueOnce(new ApiError(429, 'VERIFICATION_CODE_LOCKED', 'locked'));
    page();
    await type('111111');
    expect(await screen.findByRole('heading', { name: 'Too many wrong codes' })).toBeInTheDocument();
  });

  it('points an already confirmed address to sign in', async () => {
    calls.post.mockRejectedValueOnce(new ApiError(409, 'VERIFICATION_CODE_USED', 'used'));
    page();
    await type('111111');
    expect(await screen.findByRole('heading', { name: 'This code was already used' })).toBeInTheDocument();
  });

  it('shows a network problem as a toast and keeps what was typed', async () => {
    calls.post.mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'down'));
    page();
    await type('111111');
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server');
    expect(screen.getByLabelText('6 digit code')).toHaveValue('111111');
  });

  it('asks for the address first when it arrives without one', async () => {
    page(null);
    await userEvent.type(await screen.findByLabelText('E-mail'), 'Nadia@Example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByLabelText('6 digit code')).toBeInTheDocument();
  });

  it('blocks a second send during the cooldown, then allows it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      page({ email: 'nadia@example.com', cooldown: 3 });
      const waiting = await screen.findByRole('button', { name: /New code in \d s/ });
      expect(waiting).toBeDisabled();
      for (let second = 0; second < 3; second += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });
      }
      expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('testing-only code card', () => {
  it('shows the code in a clearly marked card when the server allows it, and copies it', async () => {
    config(true);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    calls.post.mockResolvedValue({ status: 'verified' });
    page({ email: 'nadia@example.com', cooldown: 60, previewCode: '042517' });
    expect(await screen.findByRole('heading', { name: 'TESTING ONLY EMAIL CODE' })).toBeInTheDocument();
    expect(screen.getByText('042517')).toBeInTheDocument();
    expect(screen.getByText('Demo mode: verification codes are shown on screen.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(writeText).toHaveBeenCalledWith('042517');
    await userEvent.type(screen.getByLabelText('6 digit code'), '042517');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm e-mail' }));
    expect(await screen.findByRole('heading', { name: 'E-mail confirmed' })).toBeInTheDocument();
  });

  it('never shows the card or the notice when the server has the demo setting off, even if a code is in the state', async () => {
    config(false);
    page({ email: 'nadia@example.com', cooldown: 60, previewCode: '042517' });
    await screen.findByLabelText('6 digit code');
    await waitFor(() => expect(calls.get).toHaveBeenCalledWith('/api/auth/config'));
    expect(screen.queryByText('TESTING ONLY EMAIL CODE')).not.toBeInTheDocument();
    expect(screen.queryByText('042517')).not.toBeInTheDocument();
    expect(screen.queryByText(/Demo mode/)).not.toBeInTheDocument();
  });

  it('shows no card when no code came back, even in demo mode', async () => {
    config(true);
    page({ email: 'nadia@example.com', cooldown: 60 });
    expect(await screen.findByText('Demo mode: verification codes are shown on screen.')).toBeInTheDocument();
    expect(screen.queryByText('TESTING ONLY EMAIL CODE')).not.toBeInTheDocument();
  });

  it('shows a fresh code after a resend', async () => {
    config(true);
    calls.post.mockResolvedValueOnce({ status: 'verification_sent', cooldownSeconds: 60, previewCode: '999000' });
    page({ email: 'nadia@example.com', cooldown: 0, previewCode: '042517' });
    await userEvent.click(await screen.findByRole('button', { name: 'Send a new code' }));
    expect(await screen.findByText('999000')).toBeInTheDocument();
    expect(screen.queryByText('042517')).not.toBeInTheDocument();
  });
});
