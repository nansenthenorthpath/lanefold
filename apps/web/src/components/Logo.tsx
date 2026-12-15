import { useI18n } from '../i18n/i18n';

export function Logo({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  return (
    <span className="logo">
      <svg width="24" height="24" viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#0f766e" />
        <rect x="14" y="16" width="9" height="32" rx="3" fill="#ccfbf1" />
        <rect x="27" y="16" width="9" height="22" rx="3" fill="#5eead4" />
        <rect x="40" y="16" width="9" height="27" rx="3" fill="#99f6e4" />
      </svg>
      {!compact && <span className="logo__name">{t('app.name')}</span>}
    </span>
  );
}
