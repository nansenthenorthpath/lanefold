import type { ReactNode } from 'react';
import { LOCALES, useI18n } from '../i18n/i18n';
import { PreviewBoard } from '../pages/PreviewBoard';

export function AuthLayout({ children }: { children: ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  return (
    <div className="auth">
      <aside className="auth__preview">
        <PreviewBoard />
      </aside>
      <main className="auth__form">
        <div className="auth__tools">
          <div className="segmented" role="radiogroup" aria-label={t('nav.language')}>
            {LOCALES.map((code) => (
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={locale === code}
                className={`segmented__item${locale === code ? ' is-on' : ''}`}
                onClick={() => setLocale(code)}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="auth__stack">{children}</div>
      </main>
    </div>
  );
}
