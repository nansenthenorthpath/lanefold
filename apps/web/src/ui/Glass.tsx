import { useEffect, useRef, type ElementType, type HTMLAttributes, type ReactNode } from 'react';

type Size = 'sm' | 'md' | 'lg';

interface GlassProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  size?: Size;
  children?: ReactNode;
}

const finePointer = () => typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Glass({ as: Tag = 'div', size = 'md', className = '', children, ...rest }: GlassProps) {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || !finePointer() || reducedMotion()) return;
    let frame = 0;
    const move = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = node.getBoundingClientRect();
        node.style.setProperty('--glass-x', `${event.clientX - box.left}px`);
        node.style.setProperty('--glass-y', `${event.clientY - box.top}px`);
        node.dataset.pointer = 'inside';
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      delete node.dataset.pointer;
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerleave', leave);
    };
  }, []);

  return (
    <Tag ref={ref} className={`glass glass--${size} ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  );
}
