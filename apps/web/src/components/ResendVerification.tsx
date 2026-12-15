import { useMutation } from '@tanstack/react-query';
import { api, unwrap } from '../api/client';
import { ApiError } from '../api/errors';
import { useCooldown } from '../auth/use-cooldown';
import { useI18n } from '../i18n/i18n';
import { useToast } from './Toast';

export function ResendVerification({
  email,
  initialCooldown = 0,
  onSent,
}: {
  email: string;
  initialCooldown?: number;
  onSent?: (result: { cooldownSeconds: number; previewCode?: string }) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const { remaining, start } = useCooldown(initialCooldown);
  const resend = useMutation({
    mutationFn: () => unwrap(api.POST('/api/auth/resend-verification', { body: { email } })),
    onSuccess: (result) => {
      start(result.cooldownSeconds);
      toast.show(t('checkmail.sent'));
      onSent?.(result);
    },
    onError: (error) =>
      toast.show(
        error instanceof ApiError && error.status === 429
          ? t('register.tooMany')
          : error instanceof ApiError && error.status === 0
            ? t('error.network')
            : t('error.generic'),
        'error',
      ),
  });
  const waiting = remaining > 0;
  return (
    <div className="resend">
      <button
        type="button"
        className="btn btn--wide"
        disabled={waiting || resend.isPending}
        onClick={() => resend.mutate()}
      >
        {resend.isPending
          ? t('checkmail.sending')
          : waiting
            ? t('checkmail.resendIn', { seconds: remaining })
            : t('checkmail.resend')}
      </button>
    </div>
  );
}
