import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n/i18n';
import { Logo } from '../components/Logo';
import { Glass } from '../ui/Glass';
import { NavTree } from './NavTree';

interface Props {
  collapsed: boolean;
  onToggle: () => void;
  onPalette: () => void;
  onHelp: () => void;
  onNewBoard: () => void;
}

export function Sidebar({ collapsed, onToggle, onPalette, onHelp, onNewBoard }: Props) {
  const { t } = useI18n();
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <Glass as="aside" size="lg" className={`sidebar${collapsed ? ' is-collapsed' : ''}`} aria-label={t('nav.sidebar')}>
      <div className="sidebar__head">
        <Link to="/" className="sidebar__brand" aria-label={t('app.name')}>
          <Logo compact={collapsed} />
        </Link>
        <button
          type="button"
          className="icon-btn"
          onClick={onToggle}
          aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
          aria-expanded={!collapsed}
          title={`${collapsed ? t('nav.expand') : t('nav.collapse')} ([)`}
        >
          <Icon size={16} aria-hidden="true" />
        </button>
      </div>
      <NavTree collapsed={collapsed} onPalette={onPalette} onHelp={onHelp} onNewBoard={onNewBoard} />
    </Glass>
  );
}
