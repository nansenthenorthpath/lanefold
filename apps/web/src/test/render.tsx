import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '../components/Toast';
import { I18nProvider } from '../i18n/i18n';
import { ThemeProvider } from '../theme/theme';

export function renderPage(element: ReactElement, route = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <ThemeProvider>
      <I18nProvider>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <MemoryRouter initialEntries={[route]}>{element}</MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>
      </I18nProvider>
    </ThemeProvider>,
  );
}
