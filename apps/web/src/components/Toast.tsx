import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/i18n';

interface ToastItem {
  id: number;
  message: string;
  tone: 'error' | 'info';
  undo?: () => void;
}

interface Options {
  undo?: () => void;
  duration?: number;
}

interface Toasts {
  show: (message: string, tone?: ToastItem['tone'], options?: Options) => void;
  undoLast: () => boolean;
}

const Context = createContext<Toasts | null>(null);
let nextId = 1;

const typing = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return !!element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName));
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [items, setItems] = useState<ToastItem[]>([]);
  const undoStack = useRef<{ id: number; run: () => void }[]>([]);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
    undoStack.current = undoStack.current.filter((entry) => entry.id !== id);
  }, []);

  const show = useCallback((message: string, tone: ToastItem['tone'] = 'info', options: Options = {}) => {
    const id = nextId++;
    setItems((current) => [...current.slice(-2), { id, message, tone, undo: options.undo }]);
    if (options.undo) undoStack.current = [...undoStack.current.slice(-9), { id, run: options.undo }];
    window.setTimeout(
      () => setItems((current) => current.filter((item) => item.id !== id)),
      options.duration ?? (options.undo ? 8000 : 6000),
    );
  }, []);

  const undoLast = useCallback(() => {
    const entry = undoStack.current.pop();
    if (!entry) return false;
    setItems((current) => current.filter((item) => item.id !== entry.id));
    entry.run();
    return true;
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'z' ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        typing(event.target)
      )
        return;
      if (document.querySelector('dialog[open]')) return;
      if (undoLast()) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoLast]);

  const value = useMemo(() => ({ show, undoLast }), [show, undoLast]);
  return (
    <Context.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast toast--${item.tone}`}>
            <span className="toast__text">{item.message}</span>
            {item.undo && (
              <button
                type="button"
                className="toast__action"
                onClick={() => {
                  const run = item.undo;
                  dismiss(item.id);
                  run?.();
                }}
              >
                {t('toast.undo')}
                <kbd>Z</kbd>
              </button>
            )}
          </div>
        ))}
      </div>
    </Context.Provider>
  );
}

export function useToast(): Toasts {
  const value = useContext(Context);
  if (!value) throw new Error('useToast needs a ToastProvider');
  return value;
}
