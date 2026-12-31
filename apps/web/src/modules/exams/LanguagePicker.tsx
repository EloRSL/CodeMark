import { Language, type Task } from '@codemark/contracts';
import { languageOf } from '@codemark/core';
import { cn } from 'cn';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

/** The language of a task's solution, one segment for each (A2-urejanje, "Programski jezik"; S55). */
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
      <legend className="mb-2 text-sm leading-[1.2] font-semibold">
        {t('exams.fields.language')} <span aria-hidden="true">*</span>
      </legend>
      <div className="inline-flex flex-wrap overflow-hidden rounded-lg border">
        {Language.options.map((language) => {
          const chosen = language === languageOf(task);
          return (
            <label
              key={language}
              className={cn(
                'flex min-h-9 items-center px-4 text-sm not-first:border-l has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset max-sm:min-h-11',
                chosen ? 'bg-accent font-semibold text-primary-hover' : 'bg-card',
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
              {t(`languages.${language}`)}
            </label>
          );
        })}
      </div>
      <p id={`${id}-note`} className="mt-2 text-sm text-muted-foreground">
        {t(locked ? 'exams.languageLocked' : 'exams.languageNote')}
      </p>
    </fieldset>
  );
}
