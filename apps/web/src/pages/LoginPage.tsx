import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { api, unwrap } from '../api/client';
import { ApiError } from '../api/errors';
import { authStore, useSession } from '../auth/auth-store';
import { Logo } from '../components/Logo';
import { LOCALES, useI18n } from '../i18n/i18n';
import { useToast } from '../components/Toast';
import { usePageTitle } from '../ui/hooks';
import { PreviewBoard } from './PreviewBoard';

interface FormValues {
  email: string;
  password: string;
}

export function LoginPage() {
  const { t, locale, setLocale } = useI18n();
  usePageTitle(t('login.submit'));
  const { token } = useSession();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const target = (location.state as { from?: string } | null)?.from ?? '/';

  const schema = z.object({
    email: z.string().trim().min(1, t('validation.emailRequired')).email(t('validation.emailInvalid')),
    password: z.string().min(1, t('validation.passwordRequired')),
  });
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const login = useMutation({
    mutationFn: (values: FormValues) => unwrap(api.POST('/api/auth/login', { body: values })),
    onSuccess: (result) => {
      authStore.signIn(result.accessToken, result.user);
      navigate(target, { replace: true });
    },
    onError: (error) =>
      toast.show(
        error instanceof ApiError
          ? error.code === 'INVALID_CREDENTIALS'
            ? t('login.invalid')
            : error.status === 0
              ? t('error.network')
              : t('error.generic')
          : t('error.generic'),
        'error',
      ),
  });

  if (token) return <Navigate to={target} replace />;

  const { errors } = form.formState;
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
        <form className="auth__panel" onSubmit={form.handleSubmit((values) => login.mutate(values))} noValidate>
          <Logo />
          <h1 className="auth__title">{t('login.title')}</h1>
          <div className="field">
            <label htmlFor="email">{t('login.email')}</label>
            <input
              id="email"
              className="input"
              type="email"
              autoComplete="username"
              aria-invalid={errors.email ? 'true' : 'false'}
              aria-describedby="email-error"
              {...form.register('email')}
            />
            <span id="email-error" className="field__error">
              {errors.email?.message}
            </span>
          </div>
          <div className="field">
            <label htmlFor="password">{t('login.password')}</label>
            <input
              id="password"
              className="input"
              type="password"
              autoComplete="current-password"
              aria-invalid={errors.password ? 'true' : 'false'}
              aria-describedby="password-error"
              {...form.register('password')}
            />
            <span id="password-error" className="field__error">
              {errors.password?.message}
            </span>
          </div>
          <button type="submit" className="btn btn--primary btn--wide" disabled={login.isPending}>
            {login.isPending ? t('login.submitting') : t('login.submit')}
          </button>
        </form>
      </main>
    </div>
  );
}
