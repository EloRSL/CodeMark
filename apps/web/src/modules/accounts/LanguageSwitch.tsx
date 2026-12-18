import type { Locale } from '@codemark/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { GlobeIcon } from '@phosphor-icons/react/dist/csr/Globe';
import { Fragment } from 'react';
import { cn } from 'cn';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { setLocale } from '@/i18n';
import { api, errorKey } from '@/lib/api';
import { ME_QUERY_KEY, useMe } from '@/lib/me';

/** Changes the language at once; signed in, it also saves Me.locale (S5). */
export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  const { me } = useMe();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (locale: Locale) => api('me.update', { body: { locale } }),
    onSuccess: (updated) => queryClient.setQueryData(ME_QUERY_KEY, updated),
  });

  function choose(locale: Locale) {
    setLocale(locale);
    if (me && me.locale !== locale) save.mutate(locale);
    // back on the saved language: an old error would stay over the page for no reason
    else save.reset();
  }

  return (
    <div role="group" aria-label={t('common.language')} className="relative flex items-center">
      <GlobeIcon aria-hidden="true" className="mr-0.5 size-4 text-muted-foreground" />
      {(['sl', 'en'] as const).map((locale, index) => (
        <Fragment key={locale}>
          {index > 0 && (
            <span aria-hidden="true" className="px-px text-[13px] text-muted-foreground">
              ·
            </span>
          )}
          <Button
            size="sm"
            variant="ghost"
            className={cn(
              'px-0.5 text-[13px] leading-4 font-normal hover:bg-transparent max-sm:min-w-9',
              i18n.language === locale ? 'font-semibold text-foreground' : 'text-muted-foreground',
            )}
            aria-label={`${locale.toUpperCase()} ${t(`common.locales.${locale}`)}`}
            aria-pressed={i18n.language === locale}
            onClick={() => choose(locale)}
          >
            {locale.toUpperCase()}
          </Button>
        </Fragment>
      ))}
      {save.isError && (
        // Under the switch, over the page, so a long message never widens the header row.
        <Alert className="absolute top-full right-0 z-10 mt-2 w-max max-w-72">
          {t(errorKey(save.error))}
        </Alert>
      )}
    </div>
  );
}
