import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { useI18n } from '../i18n/i18n';
import { useUnreadCount } from '../notifications/use-notifications';
import { Glass } from '../ui/Glass';
import { fades, springs } from '../ui/motion';
import { NavTree } from './NavTree';
import { isActive, tabBarItems } from './navigation';

interface TabBarProps {
  hidden: boolean;
  onPalette: () => void;
  onDrawer: () => void;
}

export function TabBar({ hidden, onPalette, onDrawer }: TabBarProps) {
  const { t } = useI18n();
  const location = useLocation();
  const unread = useUnreadCount().data ?? 0;
  return (
    <motion.div className="tabbar-wrap" animate={{ y: hidden ? 'calc(100% + 16px)' : 0 }} transition={springs.soft}>
      <Glass as="nav" size="md" className="tabbar" aria-label={t('nav.primary')}>
        {tabBarItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item, location.pathname);
          const badge = item.badge === 'unread' && unread > 0 ? unread : 0;
          const body = (
            <>
              <span className="tab__icon">
                <Icon size={20} aria-hidden="true" />
                {badge > 0 && <span className="nav-badge nav-badge--dot num">{badge > 99 ? '99+' : badge}</span>}
              </span>
              <span className="tab__label">{t(item.labelKey)}</span>
            </>
          );
          return item.to ? (
            <NavLink
              key={item.id}
              to={item.to}
              className={`tab${active ? ' is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
              aria-label={badge > 0 ? `${t(item.labelKey)}, ${t('nav.unread', { count: badge })}` : undefined}
            >
              {body}
            </NavLink>
          ) : (
            <button
              key={item.id}
              type="button"
              className="tab"
              onClick={item.action === 'palette' ? onPalette : onDrawer}
            >
              {body}
            </button>
          );
        })}
      </Glass>
    </motion.div>
  );
}

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  onPalette: () => void;
  onHelp: () => void;
  onNewBoard: () => void;
}

export function Drawer({ open, onClose, onPalette, onHelp, onNewBoard }: DrawerProps) {
  const { t } = useI18n();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    window.requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('[data-roving]')?.focus());
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="drawer-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={fades.quick}
          onPointerDown={onClose}
        >
          <motion.div
            ref={panel}
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label={t('nav.menu')}
            initial={{ x: '-100%' }}
            animate={{ x: 0, transition: springs.soft }}
            exit={{ x: '-100%', transition: fades.base }}
            drag="x"
            dragConstraints={{ left: -320, right: 0 }}
            dragElastic={0.1}
            onDragEnd={(_event, info) => info.offset.x < -80 && onClose()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <Glass size="lg" className="drawer__panel">
              <div className="sidebar__head">
                <Logo />
                <button type="button" className="icon-btn" onClick={onClose} aria-label={t('common.close')}>
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              <NavTree onNavigate={onClose} onPalette={onPalette} onHelp={onHelp} onNewBoard={onNewBoard} />
            </Glass>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
