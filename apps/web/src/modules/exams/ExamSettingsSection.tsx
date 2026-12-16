import { ExamSettings, UpdateSettingsBody, type ExamForProfessor } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { errorKey } from '@/lib/api';
import { existsInLjubljana, formatLjubljanaDateTime, parseLjubljanaDateTime } from './dateTime';
import { schemaValidationKey, schemaValidationValues } from './schemaValidation';

export type SettingsForm = {
  title: string;
  opensAt: string;
  closesAt: string;
  scale: ExamForProfessor['settings']['scale'];
  thresholds: ExamForProfessor['settings']['thresholds'];
  autocomplete: boolean;
};

/** The form's values for the exam as the server has it. */
export function settingsFormOf(professor: ExamForProfessor): SettingsForm {
  return {
    title: professor.exam.title,
    opensAt: formatLjubljanaDateTime(professor.exam.opensAt),
    closesAt: professor.exam.closesAt ? formatLjubljanaDateTime(professor.exam.closesAt) : '',
    scale: professor.settings.scale,
    thresholds: professor.settings.thresholds,
    autocomplete: professor.settings.autocomplete,
  };
}

type Feedback = { error: Error | null; isSuccess: boolean };

export function ExamSettingsSection({
  exam,
  form,
  onFormChange,
  changed,
  onSave,
  onCloseNow,
  saveFeedback,
  closeNowFeedback,
}: {
  exam: ExamForProfessor['exam'];
  form: SettingsForm;
  onFormChange: (form: SettingsForm) => void;
  changed: boolean;
  onSave: () => void;
  onCloseNow: () => void;
  saveFeedback: Feedback;
  closeNowFeedback: Feedback;
}) {
  const { t } = useTranslation();
  const set = (patch: Partial<SettingsForm>) => onFormChange({ ...form, ...patch });
  const opensAtSkipped = form.opensAt !== '' && !existsInLjubljana(form.opensAt);
  const closesAtSkipped =
    !exam.practice && form.closesAt !== '' && !existsInLjubljana(form.closesAt);
  // As the server decides (api.md #15 rules 4 and 5): a past closing time it is sent (only a changed
  // one) is stored as now. Not from exam.state, which stays as the page loaded it after the opening.
  // shortcut: uses this computer's clock at the last render, so a wrong clock or an opening that passes
  // while the form is open gives the old answer until the next edit; use the server's time once the page has it.
  const closesBeforeOpening =
    !exam.practice &&
    form.opensAt !== '' &&
    form.closesAt !== '' &&
    !opensAtSkipped &&
    !closesAtSkipped &&
    (exam.closesAt && form.closesAt === formatLjubljanaDateTime(exam.closesAt)
      ? Date.parse(exam.closesAt)
      : Math.max(Date.parse(parseLjubljanaDateTime(form.closesAt)), Date.now())) <=
      Date.parse(parseLjubljanaDateTime(form.opensAt));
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

  return (
    <details open className="rounded border p-4">
      <summary className="cursor-pointer font-medium">{t('exams.settings')}</summary>
      <div className="mt-3 space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1">
            <span>{t('exams.fields.title')}</span>
            <input
              className="w-full rounded border px-3 py-2"
              maxLength={UpdateSettingsBody.shape.title.unwrap().maxLength!}
              value={form.title}
              onChange={(e) => set({ title: e.target.value })}
            />
            {!form.title.trim() && (
              <span className="block text-sm text-red-700">
                {t('exams.validation.titleRequired')}
              </span>
            )}
          </label>
          <label className="space-y-1">
            <span>{t('exams.fields.scale')}</span>
            <select
              className="w-full rounded border px-3 py-2"
              value={form.scale}
              disabled={released}
              onChange={(e) => set({ scale: e.target.value as SettingsForm['scale'] })}
            >
              <option value="percent">{t('exams.percent')}</option>
              <option value="points">{t('exams.points')}</option>
            </select>
          </label>
          {(exam.state === 'draft' || exam.state === 'scheduled') && (
            <label className="space-y-1">
              <span>{t('exams.fields.opensAt')}</span>
              <input
                className="w-full rounded border px-3 py-2"
                type="datetime-local"
                value={form.opensAt}
                onChange={(e) => set({ opensAt: e.target.value })}
              />
              {!form.opensAt && (
                <span className="block text-sm text-red-700">
                  {t('exams.validation.openingRequired')}
                </span>
              )}
              {opensAtSkipped && (
                <span className="block text-sm text-red-700">
                  {t('exams.validation.timeSkipped')}
                </span>
              )}
            </label>
          )}
          {(exam.state === 'draft' || exam.state === 'scheduled' || exam.state === 'open') && (
            <label className="space-y-1">
              <span>{t('exams.fields.closesAt')}</span>
              <input
                className="w-full rounded border px-3 py-2"
                type="datetime-local"
                value={form.closesAt}
                disabled={exam.practice}
                onChange={(e) => set({ closesAt: e.target.value })}
              />
              {!exam.practice && !form.closesAt && (
                <span className="block text-sm text-red-700">
                  {t('exams.validation.closingRequired')}
                </span>
              )}
              {closesAtSkipped && (
                <span className="block text-sm text-red-700">
                  {t('exams.validation.timeSkipped')}
                </span>
              )}
              {closesBeforeOpening && (
                <span className="block text-sm text-red-700">
                  {t('exams.validation.closingAfterOpening')}
                </span>
              )}
            </label>
          )}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.autocomplete}
              disabled={released}
              onChange={(e) => set({ autocomplete: e.target.checked })}
            />
            {t('exams.autocomplete')}
          </label>
        </div>
        <p className="text-sm text-muted-foreground">{t('exams.timeZone')}</p>
        <div className="grid grid-cols-5 gap-2">
          {(['6', '7', '8', '9', '10'] as const).map((grade) => (
            <label key={grade} className="space-y-1">
              <span>{grade}</span>
              <input
                className="w-full rounded border px-2 py-1"
                type="number"
                step="0.5"
                value={form.thresholds[grade]}
                disabled={released}
                onChange={(e) =>
                  set({ thresholds: { ...form.thresholds, [grade]: Number(e.target.value) } })
                }
              />
              {thresholdIssues
                .filter((issue) => issue.path.join('.') === `thresholds.${grade}`)
                .map((issue) => (
                  <span key={issue.message} className="block text-sm text-red-700">
                    {issueText(issue)}
                  </span>
                ))}
            </label>
          ))}
        </div>
        {settingsFormIssues.map((issue) => (
          <p key={`${issue.path.join('.')}-${issue.message}`} className="text-sm text-red-700">
            {issueText(issue)}
          </p>
        ))}
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={
              !changed ||
              !settingsResult.success ||
              !form.title.trim() ||
              !form.opensAt ||
              (!exam.practice && !form.closesAt) ||
              opensAtSkipped ||
              closesAtSkipped ||
              closesBeforeOpening
            }
            onClick={onSave}
          >
            {t('exams.saveSettings')}
          </Button>
          {(exam.state === 'draft' || exam.state === 'open') && !exam.practice && (
            <Button variant="outline" onClick={onCloseNow}>
              {t('exams.closeNow')}
            </Button>
          )}
        </div>
        {saveFeedback.error && (
          <p
            role="alert"
            className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900"
          >
            {t(errorKey(saveFeedback.error))}
          </p>
        )}
        {saveFeedback.isSuccess && !changed && (
          <p
            role="status"
            className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900"
          >
            {t('exams.settingsSaveSuccess')}
          </p>
        )}
        {closeNowFeedback.error && (
          <p
            role="alert"
            className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900"
          >
            {t(errorKey(closeNowFeedback.error))}
          </p>
        )}
        {closeNowFeedback.isSuccess && (
          <p
            role="status"
            className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900"
          >
            {t('exams.settingsSaveSuccess')}
          </p>
        )}
      </div>
    </details>
  );
}
