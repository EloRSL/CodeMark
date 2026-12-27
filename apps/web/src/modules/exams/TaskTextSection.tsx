import { Task as TaskSchema, type Task } from '@codemark/contracts';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, FieldError, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { CodeEditor } from '@/lib/editor/CodeEditor';
import { RequiredLabel } from './formParts';
import { LanguagePicker } from './LanguagePicker';
import { MarkdownField } from './MarkdownField';
import { SectionCard } from './SectionCard';

/** Section 1 of a task: its language, title, instructions, tips and starter code (A2-urejanje). */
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
  const titleError = errorText('title');
  const starterError = errorText('starterCode');
  return (
    <SectionCard number={1} title={t('exams.sections.text')}>
      <LanguagePicker
        task={task}
        locked={languageLocked}
        onChange={(language) => update({ language })}
      />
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
