import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { registerSchema } from '@lanefold/shared';
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, unwrap } from '../api/client';
import { ApiError } from '../api/errors';
import { authMessageKey, fieldIssues } from '../auth/messages';
import { useSession } from '../auth/auth-store';
import { AuthLayout } from '../components/AuthLayout';
import { Logo } from '../components/Logo';
import { PasswordHint } from '../components/PasswordHint';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';
import { usePageTitle } from '../ui/hooks';

interface FormValues {
  name: string;
  email: string;
  password: string;
}

const FIELDS = ['name', 'email', 'password'] as const;

export function RegisterPage() {
  const { t, locale } = useI18n();
  usePageTitle(t('register.submit'));
  const { token } = useSession();
  const toast = useToast();
  const [revealed, setRevealed] = useState(false);
  const navigate = useNavigate();

  const form = useForm<FormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '' },
  });
  const password = form.watch('password');

  const register = useMutation({
    mutationFn: (values: FormValues) =>
      unwrap(
        api.POST('/api/auth/register', {
          body: { ...values, locale, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
        }),
      ),
    onSuccess: (result, values) =>
      navigate('/verify-email', {
        replace: true,
        state: {
          email: values.email.trim().toLowerCase(),
          cooldown: result.cooldownSeconds,
          previewCode: result.previewCode,
        },
      }),
    onError: (error) => {
      if (!(error instanceof ApiError)) return toast.show(t('error.generic'), 'error');
      if (error.status === 0) return toast.show(t('error.network'), 'error');
      if (error.status === 429) return toast.show(t('register.tooMany'), 'error');
      const issues = fieldIssues(error.details).filter((issue) => (FIELDS as readonly string[]).includes(issue.field));
      if (error.status === 400 && issues.length > 0) {
        for (const issue of issues) {
          const key = authMessageKey(issue.code);
          if (key) form.setError(issue.field as keyof FormValues, { message: t(key) });
        }
        return toast.show(t('register.checkFailed'), 'error');
      }
      toast.show(t('error.generic'), 'error');
    },
  });

  if (token) return <Navigate to="/" replace />;

  const message = (code: string | undefined) => {
    const key = authMessageKey(code);
    return key ? t(key) : (code ?? '');
  };
  const { errors } = form.formState;

  return (
    <AuthLayout>
      <form className="auth__panel" onSubmit={form.handleSubmit((values) => register.mutate(values))} noValidate>
        <Logo />
        <h1 className="auth__title">{t('register.title')}</h1>
        <div className="field">
          <label htmlFor="name">{t('register.name')}</label>
          <input
            id="name"
            className="input"
            autoComplete="name"
            aria-invalid={errors.name ? 'true' : 'false'}
            aria-describedby="name-error"
            {...form.register('name')}
          />
          <span id="name-error" className="field__error">
            {message(errors.name?.message)}
          </span>
        </div>
        <div className="field">
          <label htmlFor="email">{t('register.email')}</label>
          <input
            id="email"
            className="input"
            type="email"
            autoComplete="email"
            aria-invalid={errors.email ? 'true' : 'false'}
            aria-describedby="email-error"
            {...form.register('email')}
          />
          <span id="email-error" className="field__error">
            {message(errors.email?.message)}
          </span>
        </div>
        <div className="field">
          <label htmlFor="password">{t('register.password')}</label>
          <div className="auth__reveal">
            <input
              id="password"
              className="input"
              type={revealed ? 'text' : 'password'}
              autoComplete="new-password"
              aria-invalid={errors.password ? 'true' : 'false'}
              aria-describedby="password-error password-hint"
              {...form.register('password')}
            />
            <button
              type="button"
              className="auth__eye"
              aria-pressed={revealed}
              aria-label={revealed ? t('register.hidePassword') : t('register.showPassword')}
              onClick={() => setRevealed((value) => !value)}
            >
              {revealed ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </button>
          </div>
          <span id="password-error" className="field__error">
            {message(errors.password?.message)}
          </span>
          <PasswordHint id="password-hint" password={password} />
        </div>
        <button type="submit" className="btn btn--primary btn--wide" disabled={register.isPending}>
          {register.isPending ? t('register.submitting') : t('register.submit')}
        </button>
        <p className="auth__switch">
          {t('register.haveAccount')}{' '}
          <Link className="auth__link" to="/login">
            {t('register.signIn')}
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
