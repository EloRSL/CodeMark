import { ExamSettings, UpdateSettingsBody, type ExamForProfessor } from '@codemark/contracts';
import { DoorOpenIcon } from '@phosphor-icons/react/dist/csr/DoorOpen';
import { FloppyDiskIcon } from '@phosphor-icons/react/dist/csr/FloppyDisk';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  existsInLjubljana,
  formatLjubljanaDateTime,
  LAST_TIME,
  parseLjubljanaDateTime,
} from './dateTime';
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
  const { form, changed, serverNow, update, close } = settings;
  if (!form) return null;
  const set = (patch: Partial<SettingsForm>) => settings.setForm({ ...form, ...patch });
  const opensAtSkipped = form.opensAt !== '' && !existsInLjubljana(form.opensAt);
  const closesAtSkipped =
    !exam.practice && form.closesAt !== '' && !existsInLjubljana(form.closesAt);
  // As the server decides (api.md #15 rules 4 and 5): a past closing time it is sent (only a changed
  // one) is stored as now. Not from exam.state, which stays as the page loaded it after the opening.
  // Until the first exams.status answer the browser's clock stands in for the server's: the server
  // decides anyway, this only says it sooner.
  const closesBeforeOpening =
    !exam.practice &&
    form.opensAt !== '' &&
    form.closesAt !== '' &&
    !opensAtSkipped &&
    !closesAtSkipped &&
    (exam.closesAt && form.closesAt === formatLjubljanaDateTime(exam.closesAt)
      ? Date.parse(exam.closesAt)
      : Math.max(Date.parse(parseLjubljanaDateTime(form.closesAt)), serverNow ?? Date.now())) <=
      Date.parse(parseLjubljanaDateTime(form.opensAt));
  const released = exam.state === 'released'; // the server refuses new settings (api.md #15 rule 2)
  // Close now is for an exam that is open; a draft that opens later can't be closed (api.md #15 rule 5).
  const canCloseNow =
    !exam.practice &&
    (exam.state === 'open' ||
      (exam.state === 'draft' && serverNow !== null && Date.parse(exam.opensAt) <= serverNow));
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
    <section
      aria-labelledby={`${id}-title`}
      className="mx-auto flex w-full max-w-[960px] flex-col gap-4 rounded-xl border bg-card p-6 max-sm:p-4"
    >
      <h2 id={`${id}-title`} className="text-lg font-bold">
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
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
          />
          {titleMissing && <FieldError>{t('exams.validation.titleRequired')}</FieldError>}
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
              value={form.opensAt}
              onChange={(e) => set({ opensAt: e.target.value })}
            />
            {!form.opensAt && <FieldError>{t('exams.validation.openingRequired')}</FieldError>}
            {opensAtSkipped && <FieldError>{t('exams.validation.timeSkipped')}</FieldError>}
          </Field>
        )}
        {showClosesAt && (
          <Field
            data-invalid={
              (!exam.practice && !form.closesAt) || closesAtSkipped || closesBeforeOpening
            }
          >
            <FieldLabel htmlFor={`${id}-closes-at`}>{t('exams.fields.closesAt')}</FieldLabel>
            <Input
              id={`${id}-closes-at`}
              type="datetime-local"
              max={LAST_TIME}
              required={!exam.practice}
              disabled={exam.practice}
              aria-invalid={
                (!exam.practice && !form.closesAt) || closesAtSkipped || closesBeforeOpening
              }
              value={form.closesAt}
              onChange={(e) => set({ closesAt: e.target.value })}
            />
            {!exam.practice && !form.closesAt && (
              <FieldError>{t('exams.validation.closingRequired')}</FieldError>
            )}
            {closesAtSkipped && <FieldError>{t('exams.validation.timeSkipped')}</FieldError>}
            {closesBeforeOpening && (
              <FieldError>{t('exams.validation.closingAfterOpening')}</FieldError>
            )}
          </Field>
        )}
      </div>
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
      <p className="text-[13px] text-muted-foreground">{t('exams.timeZone')}</p>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-[13px] font-semibold">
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
                <Input
                  id={`${id}-threshold-${grade}`}
                  type="number"
                  step="0.5"
                  disabled={released}
                  aria-invalid={issues.length > 0}
                  value={form.thresholds[grade]}
                  onChange={(e) =>
                    set({ thresholds: { ...form.thresholds, [grade]: Number(e.target.value) } })
                  }
                />
                {issues.map((issue) => (
                  <FieldError key={issue.message}>{issueText(issue)}</FieldError>
                ))}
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
          variant="outline"
          disabled={
            !changed ||
            update.isPending ||
            !settingsResult.success ||
            titleMissing ||
            !form.opensAt ||
            (!exam.practice && !form.closesAt) ||
            opensAtSkipped ||
            closesAtSkipped ||
            closesBeforeOpening
          }
          onClick={settings.save}
        >
          <FloppyDiskIcon aria-hidden="true" />
          {t('exams.saveSettings')}
        </Button>
        {canCloseNow && (
          <Button
            variant="secondary"
            disabled={serverNow === null || close.isPending}
            onClick={settings.closeNow}
          >
            <DoorOpenIcon aria-hidden="true" />
            {t('exams.closeNow')}
          </Button>
        )}
      </div>
      {update.isSuccess && !changed && (
        <Alert variant="success">{t('exams.settingsSaveSuccess')}</Alert>
      )}
      {close.isSuccess && <Alert variant="success">{t('exams.closingNow')}</Alert>}
    </section>
  );
}
