import { Link } from 'react-router-dom';
import { EmptyState } from '../components/ui';
import { useT } from '../lib/i18n';

export function NotFoundPage() {
  const t = useT();
  return (
    <div className="py-20">
      <EmptyState title={t('notFound.title')} hint={t('notFound.hint')} />
      <div className="mt-4 text-center">
        <Link to="/" className="btn-accent inline-block">
          {t('notFound.back')}
        </Link>
      </div>
    </div>
  );
}
