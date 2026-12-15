import { LogOut } from 'lucide-react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { authStore, useSession } from '../auth/auth-store';
import { useI18n } from '../i18n/i18n';
import { NotificationBell } from '../notifications/NotificationBell';
import { Logo } from './Logo';
import { Preferences } from './Preferences';

export function AppShell() {
  const { t } = useI18n();
  const { user } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const signOut = () => {
    authStore.signOut();
    queryClient.clear();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        {t('app.skipToContent')}
      </a>
      <header className="topbar">
        <Link to="/" className="topbar__brand" aria-label={t('app.name')}>
          <Logo />
        </Link>
        <div className="topbar__spacer" />
        <Preferences />
        <NotificationBell />
        {user && <span className="topbar__user">{user.name}</span>}
        <button type="button" className="btn btn--ghost" onClick={signOut} aria-label={t('nav.signOut')}>
          <LogOut size={16} aria-hidden="true" />
          <span className="btn__label">{t('nav.signOut')}</span>
        </button>
      </header>
      <main id="main" className="main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
