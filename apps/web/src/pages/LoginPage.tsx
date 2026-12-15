import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { api, unwrap } from '../api/client';
import { ApiError } from '../api/errors';
import { authStore, useSession } from '../auth/auth-store';
import { AuthLayout } from '../components/AuthLayout';
import { Logo } from '../components/Logo';
import { ResendVerification } from '../components/ResendVerification';
import { useI18n } from '../i18n/i18n';
import { useToast } from '../components/Toast';
import { usePageTitle } from '../ui/hooks';

interface FormValues {
  email: string;
  password: string;
}

export function LoginPage() {
  const { t } = useI18n();
  usePageTitle(t('login.submit'));
  const { token } = useSession();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [unverified, setUnverified] = useState<string | null>(null);
  const target = (location.state as { from?: string } | null)?.from ?? '/';

  const schema = z.object({
    email: z.string().trim().min(1, t('validation.emailRequired')).email(t('validation.emailInvalid')),
    password: z.string().min(1, t('validation.passwordRequired')),
  });
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const demo = useQuery({
    queryKey: ['demo'],
    queryFn: () => unwrap(api.GET('/api/demo')),
    staleTime: Infinity,
    retry: false,
  });

  const login = useMutation({
    mutationFn: (values: FormValues) => unwrap(api.POST('/api/auth/login', { body: values })),
    onSuccess: (result) => {
      authStore.signIn(result.accessToken, result.user);
      navigate(target, { replace: true });
    },
    onMutate: () => setUnverified(null),
    onError: (error, values) => {
      if (error instanceof ApiError && error.code === 'EMAIL_NOT_VERIFIED') {
        setUnverified(values.email.trim().toLowerCase());
        toast.show(t('login.unverified.title'), 'error');
        return;
      }
      toast.show(
        error instanceof ApiError
          ? error.code === 'INVALID_CREDENTIALS'
            ? t('login.invalid')
            : error.status === 0
              ? t('error.network')
              : t('error.generic')
          : t('error.generic'),
        'error',
      );
    },
  });

  if (token) return <Navigate to={target} replace />;

  const { errors } = form.formState;
  return (
    <AuthLayout>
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
        <p className="auth__switch">
          {t('login.noAccount')}{' '}
          <Link className="auth__link" to="/register">
            {t('login.createAccount')}
          </Link>
        </p>
        {unverified && (
          <div className="auth__notice" role="alert">
            <strong>{t('login.unverified.title')}</strong>
            <p>{t('login.unverified.body', { email: unverified })}</p>
            <div className="auth__links">
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => navigate('/verify-email', { state: { email: unverified } })}
              >
                {t('login.unverified.enter')}
              </button>
            </div>
            <ResendVerification
              email={unverified}
              onSent={(result) =>
                navigate('/verify-email', {
                  state: { email: unverified, cooldown: result.cooldownSeconds, previewCode: result.previewCode },
                })
              }
            />
          </div>
        )}
      </form>
      {demo.data?.enabled && demo.data.password && (
        <section className="auth__panel demo" aria-labelledby="demo-title">
          <h2 id="demo-title" className="demo__title">
            {t('login.demo.title')}
          </h2>
          <p className="demo__hint">{t('login.demo.hint')}</p>
          <div className="demo__accounts">
            {demo.data.accounts.map((account) => (
              <button
                key={account.email}
                type="button"
                className="btn demo__account"
                disabled={login.isPending}
                onClick={() => login.mutate({ email: account.email, password: demo.data.password ?? '' })}
              >
                <strong>{account.name}</strong>
                <span>{t(account.role === 'OWNER' ? 'login.demo.owner' : 'login.demo.viewer')}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </AuthLayout>
  );
}
