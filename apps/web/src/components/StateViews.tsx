import { AlertTriangle, Inbox, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { ApiError } from '../api/errors';
import { useI18n } from '../i18n/i18n';

interface StateProps {
  icon?: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
  role?: 'alert' | 'status';
  page?: boolean;
}

export function State({ icon: Icon = Inbox, title, body, action, role, page }: StateProps) {
  return (
    <section className={`state${page ? ' state--page' : ''}`} role={role}>
      <Icon className="state__icon" size={36} aria-hidden="true" />
      <h2>{title}</h2>
      {body && <p>{body}</p>}
      {action}
    </section>
  );
}

export function ErrorState({ title, error, onRetry }: { title: string; error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  const body = error instanceof ApiError && error.status === 0 ? t('error.network') : t('error.generic');
  return (
    <State
      icon={AlertTriangle}
      title={title}
      body={body}
      role="alert"
      action={
        onRetry && (
          <button type="button" className="btn" onClick={onRetry}>
            {t('common.retry')}
          </button>
        )
      }
    />
  );
}
