import { ExamSettings, UpdateSettingsBody, type ExamForProfessor } from '@codemark/contracts';
import { FloppyDiskIcon } from '@phosphor-icons/react/dist/csr/FloppyDisk';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NumberInput } from '@/components/ui/number-input';
import { CloseNowButton, closingTimeIssue, ClosingTimeField, SettingsMessages } from './closing';
import { existsInLjubljana, LAST_TIME } from './dateTime';
import { Select } from './formParts';
import { schemaValidationKey, schemaValidationValues } from './schemaValidation';
import type { SettingsForm } from './settingsForm';
import type { useExamSettings } from './useExamSettings';

/** The settings tab of the exam: title, times, grading scale and thresholds (A2-nastavitve). */
export function ExamSettingsSection({
  exam,
  settings,
}: {
  exam: ExamForProfessor['exam'];
  settings: ReturnType<typeof useExamSettings>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const { form, changed, serverNow, saving } = settings;
  if (!form) return null;
  const set = (patch: Partial<SettingsForm>) => settings.setForm({ ...form, ...patch });
  const opensAtSkipped = form.opensAt !== '' && !existsInLjubljana(form.opensAt);
  const closesAtInvalid = closingTimeIssue(exam, form, serverNow) !== null;
  const released = exam.state === 'released'; // the server refuses new settings (api.md #15 rule 2)
  const settingsResult = ExamSettings.safeParse({
    scale: form.scale,
    thresholds: form.thresholds,
    autocomplete: form.autocomplete,
  });
  const settingsIssues = settingsResult.success ? [] : settingsResult.error.issues;
  const thresholdIssues = settingsIssues.filter((issue) =>
    /^thresholds\.\d+$/.test(issue.path.join('.')),
  );
  const settingsFormIssues = settingsIssues.filter((issue) => !thresholdIssues.includes(issue));
  const issueText = (issue: (typeof settingsIssues)[number]) =>
    t(schemaValidationKey(issue), schemaValidationValues(issue));
  const titleMissing = !form.title.trim();
  const showOpensAt = exam.state === 'draft' || exam.state === 'scheduled';
  const showClosesAt = showOpensAt || exam.state === 'open';

  return (
    <section aria-labelledby={`${id}-title`} className="flex w-full max-w-[720px] flex-col gap-4">
      <h2 id={`${id}-title`} className="sr-only">
        {t('exams.settings')}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={titleMissing}>
          <FieldLabel htmlFor={`${id}-exam-title`}>{t('exams.fields.title')}</FieldLabel>
          <Input
            id={`${id}-exam-title`}
            required
            maxLength={UpdateSettingsBody.shape.title.unwrap().maxLength!}
            aria-invalid={titleMissing}
            aria-describedby={titleMissing ? `${id}-title-error` : undefined}
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
          />
          {titleMissing && (
            <FieldError id={`${id}-title-error`}>{t('exams.validation.titleRequired')}</FieldError>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-scale`}>{t('exams.fields.scale')}</FieldLabel>
          <Select
            id={`${id}-scale`}
            value={form.scale}
            disabled={released}
            onChange={(e) => set({ scale: e.target.value as SettingsForm['scale'] })}
          >
            <option value="percent">{t('exams.percent')}</option>
            <option value="points">{t('exams.points')}</option>
          </Select>
        </Field>
        {showOpensAt && (
          <Field data-invalid={!form.opensAt || opensAtSkipped}>
            <FieldLabel htmlFor={`${id}-opens-at`}>{t('exams.fields.opensAt')}</FieldLabel>
            <Input
              id={`${id}-opens-at`}
              type="datetime-local"
              max={LAST_TIME}
              required
              aria-invalid={!form.opensAt || opensAtSkipped}
              aria-describedby={
                !form.opensAt || opensAtSkipped ? `${id}-opens-at-error` : undefined
              }
              value={form.opensAt}
              onChange={(e) => set({ opensAt: e.target.value })}
            />
            {!form.opensAt && (
              <FieldError id={`${id}-opens-at-error`}>
                {t('exams.validation.openingRequired')}
              </FieldError>
            )}
            {opensAtSkipped && (
              <FieldError id={`${id}-opens-at-error`}>
                {t('exams.validation.timeSkipped')}
              </FieldError>
            )}
          </Field>
        )}
        {showClosesAt && (
          <ClosingTimeField
            id={`${id}-closes-at`}
            exam={exam}
            form={form}
            serverNow={serverNow}
            onChange={(closesAt) => set({ closesAt })}
          />
        )}
      </div>
      <p className="-mt-2 text-sm text-muted-foreground">{t('exams.timeZone')}</p>
      <Field orientation="horizontal">
        <Checkbox
          id={`${id}-autocomplete`}
          checked={form.autocomplete}
          disabled={released}
          onCheckedChange={(checked) => set({ autocomplete: checked === true })}
        />
        <FieldLabel htmlFor={`${id}-autocomplete`} className="font-normal">
          {t('exams.autocomplete')}
        </FieldLabel>
      </Field>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-semibold">
          {t('exams.thresholds')}
          {form.scale === 'percent' && ' (%)'}
        </legend>
        <div className="flex flex-wrap gap-3">
          {(['6', '7', '8', '9', '10'] as const).map((grade) => {
            const issues = thresholdIssues.filter(
              (issue) => issue.path.join('.') === `thresholds.${grade}`,
            );
            return (
              <Field key={grade} className="w-24" data-invalid={issues.length > 0}>
                <FieldLabel
                  htmlFor={`${id}-threshold-${grade}`}
                  className="font-normal text-muted-foreground"
                >
                  {t('exams.gradeLabel', { grade })}
                </FieldLabel>
                <NumberInput
                  id={`${id}-threshold-${grade}`}
                  step="0.5"
                  className="[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                  disabled={released}
                  aria-invalid={issues.length > 0}
                  aria-describedby={
                    issues.length > 0 ? `${id}-threshold-${grade}-error` : undefined
                  }
                  value={form.thresholds[grade]}
                  onChange={(value) => set({ thresholds: { ...form.thresholds, [grade]: value } })}
                />
                {issues.length > 0 && (
                  <div id={`${id}-threshold-${grade}-error`}>
                    {issues.map((issue) => (
                      <FieldError key={issue.message}>{issueText(issue)}</FieldError>
                    ))}
                  </div>
                )}
              </Field>
            );
          })}
        </div>
      </fieldset>
      {settingsFormIssues.map((issue) => (
        <FieldError key={`${issue.path.join('.')}-${issue.message}`}>{issueText(issue)}</FieldError>
      ))}
      <div className="flex flex-wrap gap-3">
        <Button
          // a draft's main button is Publish, in the header
          variant={exam.state === 'draft' ? 'outline' : 'default'}
          disabled={
            !changed ||
            saving ||
            !settingsResult.success ||
            titleMissing ||
            !form.opensAt ||
            opensAtSkipped ||
            closesAtInvalid
          }
          onClick={settings.save}
        >
          <FloppyDiskIcon aria-hidden="true" />
          {t('exams.saveSettings')}
        </Button>
        <CloseNowButton exam={exam} settings={settings} />
      </div>
      <SettingsMessages exam={exam} settings={settings} saved={!changed} />
    </section>
  );
}
