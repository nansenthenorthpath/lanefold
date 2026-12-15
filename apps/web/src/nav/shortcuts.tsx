import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { GO_KEYS, MOD_KEYS } from './navigation';

interface Handlers {
  togglePalette: () => void;
  toggleSidebar: () => void;
  openHelp: () => void;
}

const typing = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName);
};

export function useGlobalShortcuts({ togglePalette, toggleSidebar, openHelp }: Handlers): void {
  const navigate = useNavigate();
  const pending = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        togglePalette();
        return;
      }
      const modTarget =
        (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey ? MOD_KEYS[event.key] : undefined;
      if (modTarget) {
        event.preventDefault();
        navigate(modTarget);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if (pending.current !== null) {
        window.clearTimeout(pending.current);
        pending.current = null;
        const target = GO_KEYS[event.key.toLowerCase()];
        if (target) {
          event.preventDefault();
          navigate(target);
        }
        return;
      }
      if (event.key === '[') toggleSidebar();
      else if (event.key === '?') openHelp();
      else if (event.key.toLowerCase() === 'g')
        pending.current = window.setTimeout(() => (pending.current = null), 1200);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, togglePalette, toggleSidebar, openHelp]);
}
