import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { ToastProvider } from './components/Toast';
import { I18nProvider } from './i18n/i18n';
import { ThemeProvider } from './theme/theme';
import { SurfaceProvider } from './ui/surface-style';
import '@fontsource-variable/inter';
import '@fontsource-variable/inter/wght.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/base.css';
import './styles/glass.css';
import './styles/shell.css';
import './styles/controls.css';
import './styles/screens.css';
import './styles/board.css';
import './styles/panel.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false } },
});

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <SurfaceProvider>
        <MotionConfig reducedMotion="user">
          <I18nProvider>
            <QueryClientProvider client={queryClient}>
              <ToastProvider>
                <BrowserRouter>
                  <App />
                </BrowserRouter>
              </ToastProvider>
            </QueryClientProvider>
          </I18nProvider>
        </MotionConfig>
      </SurfaceProvider>
    </ThemeProvider>
  </StrictMode>,
);
