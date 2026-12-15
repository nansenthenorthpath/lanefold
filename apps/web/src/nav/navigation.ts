import { Inbox, LayoutGrid, ListChecks, Menu, Search, type LucideIcon } from 'lucide-react';

export type NavId = 'boards' | 'my-work' | 'inbox' | 'search' | 'menu';

export interface NavItem {
  id: NavId;
  labelKey: 'nav.boards' | 'nav.myWork' | 'nav.inbox' | 'nav.search' | 'nav.menu';
  icon: LucideIcon;
  to?: string;
  action?: 'palette' | 'drawer';
  badge?: 'unread';
  shortcut?: string;
  inSidebar: boolean;
  inTabBar: boolean;
}

export const NAVIGATION: readonly NavItem[] = [
  { id: 'boards', labelKey: 'nav.boards', icon: LayoutGrid, to: '/', shortcut: 'G B', inSidebar: true, inTabBar: true },
  { id: 'my-work', labelKey: 'nav.myWork', icon: ListChecks, to: '/my-work', shortcut: 'G M', inSidebar: true, inTabBar: true },
  { id: 'inbox', labelKey: 'nav.inbox', icon: Inbox, to: '/inbox', badge: 'unread', shortcut: 'G I', inSidebar: true, inTabBar: true },
  { id: 'search', labelKey: 'nav.search', icon: Search, action: 'palette', shortcut: '⌘K', inSidebar: true, inTabBar: true },
  { id: 'menu', labelKey: 'nav.menu', icon: Menu, action: 'drawer', inSidebar: false, inTabBar: true },
];

export const sidebarItems = NAVIGATION.filter((item) => item.inSidebar);
export const tabBarItems = NAVIGATION.filter((item) => item.inTabBar);

export const GO_KEYS: Record<string, string> = { b: '/', m: '/my-work', i: '/inbox', s: '/settings' };

export function isActive(item: NavItem, pathname: string): boolean {
  if (!item.to) return false;
  return item.to === '/' ? pathname === '/' || pathname.startsWith('/boards') : pathname.startsWith(item.to);
}
