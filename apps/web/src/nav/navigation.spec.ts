import { describe, expect, it } from 'vitest';
import { en } from '../i18n/locales/en';
import { uk } from '../i18n/locales/uk';
import { GO_KEYS, NAVIGATION, isActive, sidebarItems, tabBarItems } from './navigation';

describe('navigation definition', () => {
  it('feeds the sidebar and the tab bar from one list, in the same order', () => {
    const shared = tabBarItems.filter((item) => item.inSidebar).map((item) => item.id);
    expect(sidebarItems.map((item) => item.id)).toEqual(shared);
    expect(tabBarItems.map((item) => item.id)).toEqual(['boards', 'my-work', 'inbox', 'search', 'menu']);
  });

  it('has a label in both languages for every item', () => {
    for (const item of NAVIGATION) {
      expect(en[item.labelKey]).toBeTruthy();
      expect(uk[item.labelKey]).toBeTruthy();
    }
  });

  it('gives every item a destination or an action', () => {
    for (const item of NAVIGATION) expect(Boolean(item.to) !== Boolean(item.action)).toBe(true);
  });

  it('marks boards as active inside a board and nothing else as active there', () => {
    const boards = NAVIGATION[0];
    expect(boards && isActive(boards, '/boards/abc')).toBe(true);
    expect(NAVIGATION.filter((item) => isActive(item, '/boards/abc'))).toHaveLength(1);
    expect(NAVIGATION.filter((item) => isActive(item, '/inbox'))).toHaveLength(1);
  });

  it('maps the go-to keys to real routes', () => {
    expect(Object.values(GO_KEYS)).toEqual(['/', '/my-work', '/inbox', '/settings']);
  });
});
