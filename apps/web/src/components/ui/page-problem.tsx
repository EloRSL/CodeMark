import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Alert } from './alert';
import { Button } from './button';

/** In place of a page that can't be shown: why, and the way out. */
export function PageProblem({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-start gap-4">
      <Alert>
        <h1>{children}</h1>
      </Alert>
      <Button asChild variant="secondary">
        <Link to="/">
          <ArrowLeftIcon aria-hidden="true" />
          {t('common.home')}
        </Link>
      </Button>
    </div>
  );
}
