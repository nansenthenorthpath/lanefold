import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Drawer, TabBar } from '../nav/MobileNav';
import { Palette } from '../nav/Palette';
import { ShortcutSheet } from '../nav/ShortcutSheet';
import { Sidebar } from '../nav/Sidebar';
import { useGlobalShortcuts } from '../nav/shortcuts';
import { useI18n } from '../i18n/i18n';
import { useNotificationSocket } from '../notifications/use-notifications';
import { useIsPhone } from '../ui/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { NewBoardDialog } from './NewBoardDialog';

const COLLAPSE_KEY = 'lanefold.sidebar';

export function AppShell() {
  const { t } = useI18n();
  const phone = useIsPhone();
  const [collapsed, setCollapsed] = useState(() => window.localStorage.getItem(COLLAPSE_KEY) === 'collapsed');
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [creating, setCreating] = useState(false);
  const [tabsHidden, setTabsHidden] = useState(false);
  const offsets = useRef(new WeakMap<EventTarget, number>());
  useNotificationSocket();
  const queryClient = useQueryClient();
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => {
      setOnline(true);
      void queryClient.invalidateQueries();
    };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, [queryClient]);

  const toggleSidebar = useCallback(() => {
    setCollapsed((value) => {
      window.localStorage.setItem(COLLAPSE_KEY, value ? 'expanded' : 'collapsed');
      return !value;
    });
  }, []);
  const togglePalette = useCallback(() => setPalette((value) => !value), []);
  const openHelp = useCallback(() => setHelp(true), []);
  useGlobalShortcuts({ togglePalette, toggleSidebar, openHelp });

  useEffect(() => {
    if (!phone) return;
    const onScroll = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.scrollHeight <= target.clientHeight) return;
      const previous = offsets.current.get(target) ?? 0;
      const delta = target.scrollTop - previous;
      offsets.current.set(target, target.scrollTop);
      if (Math.abs(delta) < 8) return;
      setTabsHidden(delta > 0 && target.scrollTop > 48);
    };
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  }, [phone]);

  useEffect(() => {
    if (!phone) return;
    let startX = -1;
    let startY = 0;
    const down = (event: PointerEvent) => {
      startX = event.clientX < 20 ? event.clientX : -1;
      startY = event.clientY;
    };
    const move = (event: PointerEvent) => {
      if (startX < 0) return;
      if (event.clientX - startX > 56 && Math.abs(event.clientY - startY) < 40) {
        startX = -1;
        setDrawer(true);
      }
    };
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
    };
  }, [phone]);

  const openPalette = useCallback(() => setPalette(true), []);
  const newBoard = useCallback(() => setCreating(true), []);

  return (
    <div className={`shell${collapsed ? ' shell--rail' : ''}${phone ? ' shell--phone' : ''}`}>
      <a className="skip-link" href="#main">
        {t('app.skipToContent')}
      </a>
      {!phone && (
        <Sidebar
          collapsed={collapsed}
          onToggle={toggleSidebar}
          onPalette={openPalette}
          onHelp={openHelp}
          onNewBoard={newBoard}
        />
      )}
      <main id="main" className="shell__main" tabIndex={-1}>
        {!online && (
          <div className="offline" role="alert">
            <span>{t('offline.banner')}</span>
            <button type="button" className="btn btn--sm" onClick={() => setOnline(navigator.onLine)}>
              {t('offline.retry')}
            </button>
          </div>
        )}
        <Outlet context={{ openDrawer: () => setDrawer(true), openPalette }} />
      </main>
      {phone && <TabBar hidden={tabsHidden} onPalette={openPalette} onDrawer={() => setDrawer(true)} />}
      {phone && (
        <Drawer
          open={drawer}
          onClose={() => setDrawer(false)}
          onPalette={openPalette}
          onHelp={openHelp}
          onNewBoard={newBoard}
        />
      )}
      <Palette open={palette} onClose={() => setPalette(false)} onNewBoard={newBoard} />
      <ShortcutSheet open={help} onClose={() => setHelp(false)} />
      <NewBoardDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
