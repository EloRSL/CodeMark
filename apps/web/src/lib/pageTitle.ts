import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The page's name in the browser's tab, which a screen reader says first: its parts, then the app.
 * Pass what is still loading as undefined; it is left out.
 */
export function usePageTitle(...parts: (string | false | undefined)[]) {
  const appName = useTranslation().t('common.appName');
  const title = [...parts.filter(Boolean), appName].join(' · ');
  useEffect(() => {
    document.title = title;
    return () => {
      document.title = appName;
    };
  }, [title, appName]);
}
