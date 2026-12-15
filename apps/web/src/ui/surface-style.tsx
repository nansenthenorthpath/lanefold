import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type SurfaceStyle = 'glass' | 'frosted' | 'solid';

const KEY = 'lanefold.surface';

function read(): SurfaceStyle {
  const value = window.localStorage.getItem(KEY);
  return value === 'frosted' || value === 'solid' ? value : 'glass';
}

interface Surface {
  style: SurfaceStyle;
  setStyle: (style: SurfaceStyle) => void;
}

const Context = createContext<Surface | null>(null);

export function SurfaceProvider({ children }: { children: ReactNode }) {
  const [style, setState] = useState<SurfaceStyle>(read);

  useEffect(() => {
    document.documentElement.dataset.surface = style;
  }, [style]);

  const value = useMemo<Surface>(
    () => ({
      style,
      setStyle: (next) => {
        window.localStorage.setItem(KEY, next);
        setState(next);
      },
    }),
    [style],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSurface(): Surface {
  const value = useContext(Context);
  if (!value) throw new Error('useSurface needs a SurfaceProvider');
  return value;
}
