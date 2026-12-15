import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { api, unwrap } from '../api/client';
import { ApiError } from '../api/errors';
import { authStore, useSession } from '../auth/auth-store';
import { Logo } from '../components/Logo';
import { Preferences } from '../components/Preferences';
import { useI18n } from '../i18n/i18n';

interface FormValues {
  email: string;
  password: string;
}

export function LoginPage() {
  const { t } = useI18n();
  const { token } = useSession();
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
  });

  if (token) return <Navigate to={target} replace />;

  const errorText =
    login.error instanceof ApiError
      ? login.error.code === 'INVALID_CREDENTIALS'
        ? t('login.invalid')
        : login.error.status === 0
          ? t('error.network')
          : login.error.status === 429
            ? t('error.generic')
            : t('error.generic')
      : null;

  const { errors } = form.formState;
  return (
    <div className="auth">
      <div className="auth__tools">
        <Preferences />
      </div>
      <form className="card auth__panel" onSubmit={form.handleSubmit((values) => login.mutate(values))} noValidate>
        <Logo />
        <div>
          <h1>{t('login.title')}</h1>
          <p>{t('login.subtitle')}</p>
        </div>
        {errorText && (
          <div className="form-alert" role="alert">
            {errorText}
          </div>
        )}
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
        <button type="submit" className="btn btn--primary" disabled={login.isPending}>
          {login.isPending ? t('login.submitting') : t('login.submit')}
        </button>
        <p className="hint">{t('login.demoHint')}</p>
      </form>
    </div>
  );
}
