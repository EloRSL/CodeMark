import { Language, type Task } from '@codemark/contracts';
import { languageOf } from '@codemark/core';
import { cn } from 'cn';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** The design's icons: logos, which Phosphor doesn't have. The Python one is of Simple Icons (CC0). */
const ICONS: Record<Language, ReactNode> = {
  python: (
    <path d="M14.25.18l.9.2.73.26.59.3.45.32.34.34.25.34.16.33.1.3.04.26.02.2-.01.13V8.5l-.05.63-.13.55-.21.46-.26.38-.3.31-.33.25-.35.19-.35.14-.33.1-.3.07-.26.04-.21.02H8.77l-.69.05-.59.14-.5.22-.41.27-.33.32-.27.35-.2.36-.15.37-.1.35-.07.32-.04.27-.02.21v3.06H3.17l-.21-.03-.28-.07-.32-.12-.35-.18-.36-.26-.36-.36-.35-.46-.32-.59-.28-.73-.21-.88-.14-1.05-.05-1.23.06-1.22.16-1.04.24-.87.32-.71.36-.57.4-.44.42-.33.42-.24.4-.16.36-.1.32-.05.24-.01h.16l.06.01h8.16v-.83H6.18l-.01-2.75-.02-.37.05-.34.11-.31.17-.28.25-.26.31-.23.38-.2.44-.18.51-.15.58-.12.64-.1.71-.06.77-.04.84-.02 1.27.05zm-6.3 1.98l-.23.33-.08.41.08.41.23.34.33.22.41.09.41-.09.33-.22.23-.34.08-.41-.08-.41-.23-.33-.33-.22-.41-.09-.41.09zm13.09 3.95l.28.06.32.12.35.18.36.27.36.35.35.47.32.59.28.73.21.88.14 1.04.05 1.23-.06 1.23-.16 1.04-.24.86-.32.71-.36.57-.4.45-.42.33-.42.24-.4.16-.36.09-.32.05-.24.02-.16-.01h-8.22v.82h5.84l.01 2.76.02.36-.05.34-.11.31-.17.29-.25.25-.31.24-.38.2-.44.17-.51.15-.58.13-.64.09-.71.07-.77.04-.84.01-1.27-.04-1.07-.14-.9-.2-.73-.25-.59-.3-.45-.33-.34-.34-.25-.34-.16-.33-.1-.3-.04-.25-.02-.2.01-.13v-5.34l.05-.64.13-.54.21-.46.26-.38.3-.32.33-.24.35-.2.35-.14.33-.1.3-.06.26-.04.21-.02.13-.01h5.84l.69-.05.59-.14.5-.21.41-.28.33-.32.27-.35.2-.36.15-.36.1-.35.07-.32.04-.28.02-.21V6.07h2.09l.14.01zm-6.47 14.25l-.23.33-.08.41.08.41.23.33.33.23.41.08.41-.08.33-.23.23-.33.08-.41-.08-.41-.23-.33-.33-.23-.41-.08-.41.08z" />
  ),
  sql: (
    <>
      <ellipse cx="12" cy="2.9" rx="7.2" ry="2.4" />
      <path d="M2.4 4.6v16c0 1.9 4.3 3.4 9.6 3.4s9.6-1.5 9.6-3.4v-16C20.3 6 16.5 7 12 7S3.7 6 2.4 4.6z" />
      <text x="12" y="16.4" textAnchor="middle" className="fill-card text-[7.5px] font-bold">
        SQL
      </text>
    </>
  ),
  javascript: (
    <>
      <path d="M0 0h24v24H0z" />
      <text x="22" y="21.5" textAnchor="end" className="fill-card text-[12px] font-bold">
        JS
      </text>
    </>
  ),
};

/** The language of a task's solution, one card for each (A2-urejanje, "Programski jezik"; S55). */
export function LanguagePicker({
  task,
  locked,
  onChange,
}: {
  task: Task;
  /** The task is published, so it keeps its language (api.md #17). */
  locked: boolean;
  /** Undefined for Python, which the app never stores. */
  onChange: (language: Language | undefined) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <fieldset disabled={locked} aria-describedby={`${id}-note`} className="min-w-0">
      <legend className="mb-2 text-[13px] leading-[1.2] font-semibold">
        {t('exams.fields.language')} <span aria-hidden="true">*</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {Language.options.map((language) => {
          const chosen = language === languageOf(task);
          return (
            <label
              key={language}
              className={cn(
                'flex h-[84px] w-28 flex-col items-center justify-center gap-2 rounded-lg border text-[13px] has-focus-visible:ring-2 has-focus-visible:ring-ring',
                chosen
                  ? 'border-primary bg-accent font-semibold text-primary-hover ring-1 ring-primary'
                  : 'border-border bg-card',
                locked ? 'cursor-not-allowed' : 'cursor-pointer',
                locked && !chosen && 'opacity-50',
              )}
            >
              <input
                type="radio"
                name={id}
                className="sr-only"
                checked={chosen}
                onChange={() => onChange(language === 'python' ? undefined : language)}
              />
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className={cn('size-8 fill-current', !chosen && 'text-muted-foreground')}
              >
                {ICONS[language]}
              </svg>
              {t(`languages.${language}`)}
            </label>
          );
        })}
      </div>
      <p id={`${id}-note`} className="mt-2 text-[13px] text-muted-foreground">
        {t(locked ? 'exams.languageLocked' : 'exams.languageNote')}
      </p>
    </fieldset>
  );
}
