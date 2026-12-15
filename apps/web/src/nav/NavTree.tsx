import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Ellipsis,
  Languages,
  LifeBuoy,
  LogOut,
  MoonStar,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Settings,
  SunMedium,
  SunMoon,
} from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { useForm } from 'react-hook-form';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { api, unwrap } from '../api/client';
import { authStore, useSession } from '../auth/auth-store';
import { Dialog } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { LOCALES, useI18n } from '../i18n/i18n';
import { useUnreadCount } from '../notifications/use-notifications';
import { useTheme, type ThemeChoice } from '../theme/theme';
import { Avatar, boardColor } from '../ui/Avatar';
import { Popover } from '../ui/Popover';
import { useSurface, type SurfaceStyle } from '../ui/surface-style';
import { NAVIGATION, isActive, sidebarItems, type NavItem } from './navigation';
import { togglePin, usePinned, useRecent } from './pins';
import { useBoards } from './use-boards';

interface Props {
  collapsed?: boolean;
  onNavigate?: () => void;
  onPalette: () => void;
  onHelp: () => void;
  onNewBoard: () => void;
}

function Keys({ combo }: { combo: string }) {
  const parts = combo.includes(' ') ? combo.split(' ') : combo.startsWith('⌘') ? ['⌘', combo.slice(1)] : [combo];
  return (
    <span className="nav-item__keys" aria-hidden="true">
      {parts.map((part, index) => (
        <kbd key={index} className="keycap">
          {part}
        </kbd>
      ))}
    </span>
  );
}

function roving(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const targets = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-roving]'));
  const index = targets.indexOf(document.activeElement as HTMLElement);
  if (index === -1) return;
  event.preventDefault();
  const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
  targets[(next + targets.length) % targets.length]?.focus();
}

export function NavTree({ collapsed = false, onNavigate, onPalette, onHelp, onNewBoard }: Props) {
  const { t } = useI18n();
  const location = useLocation();
  const boards = useBoards();
  const pinned = usePinned();
  const recent = useRecent();
  const unread = useUnreadCount().data ?? 0;
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const list = boards.data ?? [];
  const pinnedBoards = pinned.map((id) => list.find((board) => board.id === id)).filter((board) => board !== undefined);
  const recentBoards = recent
    .filter((id) => !pinned.includes(id))
    .map((id) => list.find((board) => board.id === id))
    .filter((board) => board !== undefined);
  const others = list.filter((board) => !pinned.includes(board.id) && !recent.includes(board.id));

  const item = (nav: NavItem) => {
    const Icon = nav.icon;
    const label = t(nav.labelKey);
    const badge = nav.badge === 'unread' && unread > 0 ? unread : 0;
    const content = (
      <>
        <Icon size={16} aria-hidden="true" />
        {!collapsed && <span className="nav-item__label">{label}</span>}
        {!collapsed && nav.shortcut && !badge && <Keys combo={nav.shortcut} />}
        {badge > 0 && (
          <span className="nav-badge num" aria-label={t('nav.unread', { count: badge })}>
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </>
    );
    if (nav.to) {
      return (
        <NavLink
          key={nav.id}
          to={nav.to}
          end={nav.to === '/'}
          data-roving
          className={`nav-item${isActive(nav, location.pathname) ? ' is-active' : ''}`}
          aria-current={isActive(nav, location.pathname) ? 'page' : undefined}
          aria-label={collapsed ? label : undefined}
          title={collapsed ? label : undefined}
          onClick={onNavigate}
        >
          {content}
        </NavLink>
      );
    }
    return (
      <button
        key={nav.id}
        type="button"
        data-roving
        className="nav-item"
        aria-label={collapsed ? label : undefined}
        title={collapsed ? label : undefined}
        onClick={() => {
          onNavigate?.();
          onPalette();
        }}
      >
        {content}
      </button>
    );
  };

  const boardRow = (board: NonNullable<typeof list>[number]) => {
    const active = location.pathname === `/boards/${board.id}` || location.pathname.startsWith(`/boards/${board.id}/`);
    const isPinned = pinned.includes(board.id);
    return (
      <div key={board.id} className={`tree-row${active ? ' is-active' : ''}`}>
        <NavLink
          to={`/boards/${board.id}`}
          data-roving
          className="tree-row__link"
          aria-current={active ? 'page' : undefined}
          title={collapsed ? board.name : undefined}
          aria-label={collapsed ? board.name : undefined}
          onClick={onNavigate}
        >
          <span className="tree-dot" style={{ background: boardColor(board.id) }} aria-hidden="true" />
          {!collapsed && <span className="tree-row__name">{board.name}</span>}
          {board.wipAlert && (
            <span className="wip-dot" role="img" aria-label={t('nav.wipAlert')} title={t('nav.wipAlert')} />
          )}
        </NavLink>
        {!collapsed && (
          <Popover
            label={t('nav.boardActions', { name: board.name })}
            placement="bottom-end"
            trigger={(props) => (
              <button
                type="button"
                className="tree-row__more"
                aria-label={t('nav.boardActions', { name: board.name })}
                {...props}
              >
                <Ellipsis size={14} aria-hidden="true" />
              </button>
            )}
          >
            {(close) => (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    togglePin(board.id);
                    close();
                  }}
                >
                  {isPinned ? <PinOff size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}
                  {isPinned ? t('nav.unpin') : t('nav.pin')}
                </button>
                {board.role === 'OWNER' && (
                  <button
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      close();
                      setRenaming({ id: board.id, name: board.name });
                    }}
                  >
                    <Pencil size={15} aria-hidden="true" />
                    {t('nav.rename')}
                  </button>
                )}
              </>
            )}
          </Popover>
        )}
      </div>
    );
  };

  const group = (key: 'nav.pinned' | 'nav.recent' | 'nav.allBoards', rows: typeof list) =>
    rows.length > 0 && (
      <div className="tree-group" role="group" aria-label={t(key)}>
        {!collapsed && <h2 className="group-label">{t(key)}</h2>}
        {rows.map(boardRow)}
      </div>
    );

  return (
    <nav className="nav" aria-label={t('nav.primary')} onKeyDown={roving}>
      <div className="nav__primary">{sidebarItems.map(item)}</div>
      <div className="nav__tree">
        {group('nav.pinned', pinnedBoards)}
        {group('nav.recent', recentBoards)}
        {group('nav.allBoards', others)}
        <button
          type="button"
          data-roving
          className="nav-item nav-item--quiet"
          onClick={() => {
            onNavigate?.();
            onNewBoard();
          }}
          aria-label={collapsed ? t('boards.new') : undefined}
          title={collapsed ? t('boards.new') : undefined}
        >
          <Plus size={16} aria-hidden="true" />
          {!collapsed && <span className="nav-item__label">{t('boards.new')}</span>}
        </button>
      </div>
      <div className="nav__footer">
        <NavLink
          to="/settings"
          data-roving
          className={`nav-item${location.pathname.startsWith('/settings') ? ' is-active' : ''}`}
          aria-current={location.pathname.startsWith('/settings') ? 'page' : undefined}
          aria-label={collapsed ? t('nav.settings') : undefined}
          title={collapsed ? t('nav.settings') : undefined}
          onClick={onNavigate}
        >
          <Settings size={16} aria-hidden="true" />
          {!collapsed && <span className="nav-item__label">{t('nav.settings')}</span>}
        </NavLink>
        <LanguageItem collapsed={collapsed} />
        <button
          type="button"
          data-roving
          className="nav-item"
          onClick={() => {
            onNavigate?.();
            onHelp();
          }}
          aria-label={collapsed ? t('nav.help') : undefined}
          title={collapsed ? t('nav.help') : undefined}
        >
          <LifeBuoy size={16} aria-hidden="true" />
          {!collapsed && <span className="nav-item__label">{t('nav.help')}</span>}
          {!collapsed && <Keys combo="?" />}
        </button>
        <UserMenu collapsed={collapsed} onNavigate={onNavigate} />
      </div>
      {renaming && <RenameDialog board={renaming} onClose={() => setRenaming(null)} />}
    </nav>
  );
}

function LanguageItem({ collapsed }: { collapsed: boolean }) {
  const { t, locale, setLocale } = useI18n();
  return (
    <Popover
      label={t('nav.language')}
      placement="top-start"
      trigger={(props) => (
        <button
          type="button"
          data-roving
          className="nav-item"
          aria-label={`${t('nav.language')}: ${locale === 'uk' ? 'Українська' : 'English'}`}
          title={collapsed ? t('nav.language') : undefined}
          {...props}
        >
          <Languages size={16} aria-hidden="true" />
          {!collapsed && <span className="nav-item__label">{t('nav.language')}</span>}
          {!collapsed && <span className="nav-item__key">{locale.toUpperCase()}</span>}
        </button>
      )}
    >
      {(close) =>
        LOCALES.map((code) => (
          <button
            key={code}
            type="button"
            role="menuitemradio"
            aria-checked={locale === code}
            className="menu-item"
            onClick={() => {
              setLocale(code);
              close();
            }}
          >
            {locale === code ? <Check size={15} aria-hidden="true" /> : <span className="menu-item__gap" />}
            {code === 'uk' ? 'Українська' : 'English'}
          </button>
        ))
      }
    </Popover>
  );
}

const THEMES: { id: ThemeChoice; icon: typeof SunMedium; key: 'theme.light' | 'theme.dark' | 'theme.system' }[] = [
  { id: 'light', icon: SunMedium, key: 'theme.light' },
  { id: 'dark', icon: MoonStar, key: 'theme.dark' },
  { id: 'system', icon: SunMoon, key: 'theme.system' },
];

function UserMenu({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { t } = useI18n();
  const { user } = useSession();
  const { choice, setChoice } = useTheme();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { style, setStyle } = useSurface();
  if (!user) return null;
  const signOut = () => {
    onNavigate?.();
    authStore.signOut();
    queryClient.clear();
    navigate('/login', { replace: true });
  };
  const surfaces: SurfaceStyle[] = ['glass', 'frosted', 'solid'];
  return (
    <Popover
      label={t('nav.account')}
      placement="top-start"
      trigger={(props) => (
        <button
          type="button"
          data-roving
          className="nav-item nav-item--user"
          aria-label={`${t('nav.account')}: ${user.name}`}
          title={collapsed ? user.name : undefined}
          {...props}
        >
          <Avatar name={user.name} seed={user.id} size={22} />
          {!collapsed && (
            <span className="nav-item__stack">
              <span className="nav-item__label">{user.name}</span>
              <span className="nav-item__sub">{user.email}</span>
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="menu-label">{t('nav.theme')}</div>
          {THEMES.map(({ id, icon: Icon, key }) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={choice === id}
              className="menu-item"
              onClick={() => setChoice(id)}
            >
              <Icon size={15} aria-hidden="true" />
              {t(key)}
              {choice === id && <Check size={14} className="menu-item__check" aria-hidden="true" />}
            </button>
          ))}
          <div className="menu-label">{t('settings.surface')}</div>
          {surfaces.map((id) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={style === id}
              className="menu-item"
              onClick={() => setStyle(id)}
            >
              <span className="menu-item__gap" />
              {t(`surface.${id}`)}
              {style === id && <Check size={14} className="menu-item__check" aria-hidden="true" />}
            </button>
          ))}
          <div className="menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              close();
              signOut();
            }}
          >
            <LogOut size={15} aria-hidden="true" />
            {t('nav.signOut')}
          </button>
        </>
      )}
    </Popover>
  );
}

function RenameDialog({ board, onClose }: { board: { id: string; name: string }; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const schema = z.object({
    name: z.string().trim().min(1, t('validation.nameRequired')).max(120, t('validation.nameTooLong')),
  });
  const form = useForm<{ name: string }>({ resolver: zodResolver(schema), defaultValues: { name: board.name } });
  const rename = useMutation({
    mutationFn: (values: { name: string }) =>
      unwrap(api.PATCH('/api/boards/{boardId}', { params: { path: { boardId: board.id } }, body: values })),
    onError: () => toast.show(t('error.generic'), 'error'),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['boards'] });
      await queryClient.invalidateQueries({ queryKey: ['board', board.id] });
      onClose();
    },
  });
  return (
    <Dialog open title={t('nav.renameTitle')} onClose={onClose}>
      <form onSubmit={form.handleSubmit((values) => rename.mutate(values))} noValidate>
        <div className="field">
          <label htmlFor="rename-board">{t('boards.nameLabel')}</label>
          <input
            id="rename-board"
            className="input"
            autoFocus
            aria-invalid={form.formState.errors.name ? 'true' : 'false'}
            {...form.register('name')}
          />
          <span className="field__error">{form.formState.errors.name?.message}</span>
        </div>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn--primary" disabled={rename.isPending}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export { NAVIGATION };
