import { Language, Task as TaskSchema, type Task } from '@codemark/contracts';
import { languageOf } from '@codemark/core';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, FieldError, FieldLabel, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { CodeEditor } from '@/lib/editor/CodeEditor';
import { RequiredLabel, Select } from './formParts';
import { MarkdownField } from './MarkdownField';
import { SectionCard } from './SectionCard';

/** Section 1 of a task: its title, language, instructions, tips and starter code (A2-urejanje). */
export function TaskTextSection({
  task,
  update,
  errorText,
  languageLocked,
}: {
  task: Task;
  update: (patch: Partial<Task>) => void;
  errorText: (...path: (string | number)[]) => string | null;
  languageLocked: boolean;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const languageId = useId();
  const titleError = errorText('title');
  const starterError = errorText('starterCode');
  return (
    <SectionCard number={1} title={t('exams.sections.text')}>
      <Field data-invalid={titleError !== null}>
        <RequiredLabel htmlFor={titleId}>{t('exams.fields.taskTitle')}</RequiredLabel>
        <Input
          id={titleId}
          required
          maxLength={TaskSchema.shape.title.maxLength!}
          aria-invalid={titleError !== null}
          aria-describedby={titleError ? `${titleId}-error` : undefined}
          value={task.title}
          onChange={(e) => update({ title: e.target.value })}
        />
        {titleError && <FieldError id={`${titleId}-error`}>{titleError}</FieldError>}
      </Field>
      <Field className="max-w-sm">
        <FieldLabel htmlFor={languageId}>{t('exams.fields.language')}</FieldLabel>
        <Select
          id={languageId}
          disabled={languageLocked}
          aria-describedby={languageLocked ? `${languageId}-locked` : undefined}
          value={languageOf(task)}
          onChange={(e) => {
            const language = Language.parse(e.target.value);
            update({ language: language === 'python' ? undefined : language });
          }}
        >
          {Language.options.map((language) => (
            <option key={language} value={language}>
              {t(`languages.${language}`)}
            </option>
          ))}
        </Select>
        {languageLocked && (
          <p id={`${languageId}-locked`} className="text-[13px] text-muted-foreground">
            {t('exams.languageLocked')}
          </p>
        )}
      </Field>
      <MarkdownField
        label={t('exams.fields.instructions')}
        required
        maxLength={TaskSchema.shape.instructions.maxLength!}
        value={task.instructions}
        onChange={(instructions) => update({ instructions })}
        error={errorText('instructions')}
        minHeight="8rem"
      />
      <MarkdownField
        label={t('exams.fields.tips')}
        maxLength={TaskSchema.shape.tips.maxLength!}
        value={task.tips}
        onChange={(tips) => update({ tips })}
        error={errorText('tips')}
        minHeight="5rem"
      />
      <p className="-mt-2 text-[13px] text-muted-foreground">{t('exams.markdownSupported')}</p>
      <Field data-invalid={starterError !== null}>
        <FieldTitle>{t('exams.fields.starterCode')}</FieldTitle>
        <CodeEditor
          value={task.starterCode}
          onChange={(starterCode) => update({ starterCode })}
          autocomplete={false}
          language={task.language}
          label={t('exams.fields.starterCode')}
        />
        {starterError && <FieldError>{starterError}</FieldError>}
      </Field>
    </SectionCard>
  );
}
