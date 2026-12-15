import { AnimatePresence, motion } from 'motion/react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Glass } from './Glass';
import { fades, materialize, springs } from './motion';

type Placement = 'bottom-start' | 'bottom-end' | 'top-start' | 'right-start';

interface PopoverProps {
  label: string;
  placement?: Placement;
  trigger: (props: {
    ref: (node: HTMLElement | null) => void;
    onClick: () => void;
    'aria-haspopup': 'menu';
    'aria-expanded': boolean;
    'aria-controls': string | undefined;
  }) => ReactNode;
  children: (close: () => void) => ReactNode;
}

export function Popover({ label, placement = 'bottom-start', trigger, children }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState<{ left: number; top: number; origin: string } | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const rect = anchor.current.getBoundingClientRect();
    const width = 232;
    const clamp = (value: number) => Math.min(Math.max(8, value), window.innerWidth - width - 8);
    if (placement === 'top-start') setBox({ left: clamp(rect.left), top: rect.top - 8, origin: 'bottom left' });
    else if (placement === 'right-start') setBox({ left: rect.right + 8, top: rect.top, origin: 'top left' });
    else if (placement === 'bottom-end')
      setBox({ left: clamp(rect.right - width), top: rect.bottom + 8, origin: 'top right' });
    else setBox({ left: clamp(rect.left), top: rect.bottom + 8, origin: 'top left' });
  }, [open, placement]);

  useEffect(() => {
    if (!open) return;
    const items = () =>
      Array.from(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
    window.requestAnimationFrame(() => items()[0]?.focus());
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !anchor.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      anchor.current?.focus();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  const up = placement === 'top-start';
  return (
    <>
      {trigger({
        ref: (node) => {
          anchor.current = node;
        },
        onClick: () => setOpen((value) => !value),
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? id : undefined,
      })}
      {createPortal(
        <AnimatePresence>
          {open && box && (
            <motion.div
              key="popover"
              className="popover"
              style={{ left: box.left, top: box.top, transformOrigin: box.origin, translateY: up ? '-100%' : 0 }}
              initial={materialize.initial}
              animate={{ ...materialize.animate, transition: springs.snappy }}
              exit={{ ...materialize.exit, transition: fades.quick }}
            >
              <Glass size="md" className="popover__panel">
                <div ref={panel} id={id} role="menu" aria-label={label} onKeyDown={onKeyDown}>
                  {children(close)}
                </div>
              </Glass>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
