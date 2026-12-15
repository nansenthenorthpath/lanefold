import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AUTH_CODES, verifyEmailSchema, VERIFICATION_CODE_LENGTH } from '@lanefold/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { api, unwrap } from '../api/client';
import { ApiError } from '../api/errors';
import { authMessageKey } from '../auth/messages';
import { AuthLayout } from '../components/AuthLayout';
import { Logo } from '../components/Logo';
import { ResendVerification } from '../components/ResendVerification';
import { TestCodeCard } from '../components/TestCodeCard';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n/i18n';
import { usePageTitle } from '../ui/hooks';

interface RouteState {
  email?: string;
  cooldown?: number;
  previewCode?: string;
}

type Outcome = 'entering' | 'done' | 'expired' | 'locked' | 'used';

const emailOnly = z.object({ email: verifyEmailSchema.shape.email });

export function VerifyEmailPage() {
  const { t } = useI18n();
  usePageTitle(t('verify.title'));
  const location = useLocation();
  const [params] = useSearchParams();
  const state = (location.state ?? {}) as RouteState;
  const [email, setEmail] = useState(() => (state.email ?? params.get('email') ?? '').trim().toLowerCase());
  const [previewCode, setPreviewCode] = useState<string | undefined>(state.previewCode);
  const [outcome, setOutcome] = useState<Outcome>('entering');
  const config = useQuery({
    queryKey: ['auth-config'],
    queryFn: () => unwrap(api.GET('/api/auth/config')),
    staleTime: Infinity,
    retry: false,
  });
  const demo = config.data?.mailPreview === true;

  return (
    <AuthLayout>
      <section className="auth__panel" aria-labelledby="verify-title">
        <Logo />
        {!email ? (
          <AskEmail onEmail={setEmail} />
        ) : outcome === 'done' ? (
          <Done />
        ) : outcome === 'used' ? (
          <Used />
        ) : (
          <EnterCode
            email={email}
            outcome={outcome}
            cooldown={state.cooldown ?? 0}
            previewCode={demo ? previewCode : undefined}
            demo={demo}
            onOutcome={setOutcome}
            onNewCode={(code) => {
              if (code) setPreviewCode(code);
              setOutcome('entering');
            }}
            onChangeEmail={() => {
              setEmail('');
              setPreviewCode(undefined);
              setOutcome('entering');
            }}
          />
        )}
      </section>
    </AuthLayout>
  );
}

function AskEmail({ onEmail }: { onEmail: (email: string) => void }) {
  const { t } = useI18n();
  const form = useForm<{ email: string }>({ resolver: zodResolver(emailOnly), defaultValues: { email: '' } });
  const key = authMessageKey(form.formState.errors.email?.message);
  return (
    <form onSubmit={form.handleSubmit((values) => onEmail(values.email))} noValidate>
      <h1 id="verify-title" className="auth__title">
        {t('verify.title')}
      </h1>
      <p className="auth__lead">{t('verify.askEmail')}</p>
      <div className="field">
        <label htmlFor="verify-email">{t('verify.email')}</label>
        <input
          id="verify-email"
          className="input"
          type="email"
          autoComplete="email"
          aria-invalid={form.formState.errors.email ? 'true' : 'false'}
          aria-describedby="verify-email-error"
          {...form.register('email')}
        />
        <span id="verify-email-error" className="field__error">
          {key ? t(key) : ''}
        </span>
      </div>
      <button type="submit" className="btn btn--primary btn--wide">
        {t('verify.continue')}
      </button>
      <div className="auth__links">
        <Link className="auth__link" to="/login">
          {t('verify.signIn')}
        </Link>
      </div>
    </form>
  );
}

function Done() {
  const { t } = useI18n();
  return (
    <>
      <h1 id="verify-title" className="auth__title">
        {t('verify.done.title')}
      </h1>
      <p className="auth__lead" role="status">
        {t('verify.done.body')}
      </p>
      <Link className="btn btn--primary btn--wide" to="/login">
        {t('verify.done.action')}
      </Link>
    </>
  );
}

function Used() {
  const { t } = useI18n();
  return (
    <>
      <h1 id="verify-title" className="auth__title">
        {t('verify.used.title')}
      </h1>
      <p className="auth__lead" role="status">
        {t('verify.used.body')}
      </p>
      <Link className="btn btn--primary btn--wide" to="/login">
        {t('verify.done.action')}
      </Link>
    </>
  );
}

function EnterCode({
  email,
  outcome,
  cooldown,
  previewCode,
  demo,
  onOutcome,
  onNewCode,
  onChangeEmail,
}: {
  email: string;
  outcome: Outcome;
  cooldown: number;
  previewCode?: string;
  demo: boolean;
  onOutcome: (outcome: Outcome) => void;
  onNewCode: (code: string | undefined) => void;
  onChangeEmail: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm<{ code: string }>({
    resolver: zodResolver(verifyEmailSchema.pick({ code: true })),
    defaultValues: { code: '' },
  });
  const verify = useMutation({
    mutationFn: (values: { code: string }) =>
      unwrap(api.POST('/api/auth/verify-email', { body: { email, code: values.code } })),
    onSuccess: () => onOutcome('done'),
    onError: (error) => {
      if (!(error instanceof ApiError) || error.status === 0) return toast.show(t('error.network'), 'error');
      if (error.code === AUTH_CODES.codeExpired) return onOutcome('expired');
      if (error.code === AUTH_CODES.codeLocked) return onOutcome('locked');
      if (error.code === AUTH_CODES.codeUsed) return onOutcome('used');
      if (error.code === AUTH_CODES.codeInvalid) {
        form.setError('code', { message: t('verify.invalidCode') });
        return toast.show(t('verify.invalidCode'), 'error');
      }
      if (error.status === 429) return toast.show(t('register.tooMany'), 'error');
      toast.show(t('error.generic'), 'error');
    },
  });
  const key = authMessageKey(form.formState.errors.code?.message);
  const codeError = key ? t(key) : form.formState.errors.code?.message;
  const blocked = outcome === 'expired' || outcome === 'locked';

  return (
    <>
      <h1 id="verify-title" className="auth__title">
        {outcome === 'expired'
          ? t('verify.expired.title')
          : outcome === 'locked'
            ? t('verify.locked.title')
            : t('verify.title')}
      </h1>
      <p className="auth__lead" role="status">
        {outcome === 'expired'
          ? t('verify.expired.body')
          : outcome === 'locked'
            ? t('verify.locked.body')
            : t('checkmail.body', { email })}
      </p>
      {demo && <p className="auth__demo">{t('testcode.notice')}</p>}
      {previewCode && <TestCodeCard code={previewCode} />}
      {!blocked && (
        <form onSubmit={form.handleSubmit((values) => verify.mutate(values))} noValidate>
          <div className="field">
            <label htmlFor="code">{t('verify.code')}</label>
            <input
              id="code"
              className="input input--code num"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={VERIFICATION_CODE_LENGTH}
              aria-invalid={form.formState.errors.code ? 'true' : 'false'}
              aria-describedby="code-error"
              {...form.register('code')}
            />
            <span id="code-error" className="field__error">
              {codeError}
            </span>
          </div>
          <button type="submit" className="btn btn--primary btn--wide" disabled={verify.isPending}>
            {verify.isPending ? t('verify.submitting') : t('verify.submit')}
          </button>
        </form>
      )}
      <div className="auth__resend">
        <ResendVerification
          key={blocked ? 'blocked' : 'open'}
          email={email}
          initialCooldown={blocked ? 0 : cooldown}
          onSent={(result) => {
            form.reset();
            onNewCode(result.previewCode);
          }}
        />
      </div>
      {!blocked && <p className="auth__note">{t('verify.spam')}</p>}
      <div className="auth__links">
        <button type="button" className="auth__link" onClick={onChangeEmail}>
          {t('verify.changeEmail')}
        </button>
        <Link className="auth__link" to="/login">
          {t('verify.signIn')}
        </Link>
      </div>
    </>
  );
}
