import { ShieldOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { State } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';

export function ForbiddenPage() {
  const { t } = useI18n();
  return (
    <State
      page
      icon={ShieldOff}
      title={t('forbidden.title')}
      body={t('forbidden.body')}
      action={
        <Link className="btn btn--primary" to="/">
          {t('common.backToBoards')}
        </Link>
      }
    />
  );
}
