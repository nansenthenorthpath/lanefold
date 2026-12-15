import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { State } from '../components/StateViews';
import { useI18n } from '../i18n/i18n';
import { usePageTitle } from '../ui/hooks';

export function NotFoundPage() {
  const { t } = useI18n();
  usePageTitle(t('notFound.title'));
  return (
    <State
      page
      icon={Compass}
      title={t('notFound.title')}
      body={t('notFound.body')}
      action={
        <Link className="btn btn--primary" to="/">
          {t('common.backToBoards')}
        </Link>
      }
    />
  );
}
