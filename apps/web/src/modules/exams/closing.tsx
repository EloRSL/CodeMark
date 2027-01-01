import { LIMITS, type ExamForProfessor } from '@codemark/contracts';
import { LockIcon } from '@phosphor-icons/react/dist/csr/Lock';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useTranslation } from 'react-i18next';
import { Alert, SavedAlert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  existsInLjubljana,
  formatLjubljanaDateTime,
  LAST_TIME,
  parseLjubljanaDateTime,
} from './dateTime';
import type { SettingsForm } from './settingsForm';
import type { useExamSettings } from './useExamSettings';

/** The closing time and Close now, on the Settings tab and on the overview of a running exam. */

type Exam = ExamForProfessor['exam'];

/** What is wrong with the form's closing time, as a key under exams.validation; null when it is fine. */
export function closingTimeIssue(exam: Exam, form: SettingsForm, serverNow: number | null) {
  if (exam.practice) return null;
  if (!form.closesAt) return 'closingRequired';
  if (!existsInLjubljana(form.closesAt)) return 'timeSkipped';
  if (form.opensAt === '' || !existsInLjubljana(form.opensAt)) return null;
  // As the server decides (api.md #15 rules 4 and 5): a past closing time it is sent (only a changed
  // one) is stored as now. Not from exam.state, which stays as the page loaded it after the opening.
  // Until the first exams.status answer the browser's clock stands in for the server's: the server
  // decides anyway, this only says it sooner.
  const closes =
    exam.closesAt && form.closesAt === formatLjubljanaDateTime(exam.closesAt)
      ? Date.parse(exam.closesAt)
      : Math.max(Date.parse(parseLjubljanaDateTime(form.closesAt)), serverNow ?? Date.now());
  return closes <= Date.parse(parseLjubljanaDateTime(form.opensAt)) ? 'closingAfterOpening' : null;
}

export function ClosingTimeField({
  id,
  exam,
  form,
  serverNow,
  onChange,
}: {
  id: string;
  exam: Exam;
  form: SettingsForm;
  serverNow: number | null;
  onChange: (closesAt: string) => void;
}) {
  const { t } = useTranslation();
  const issue = closingTimeIssue(exam, form, serverNow);
  return (
    <Field data-invalid={issue !== null}>
      <FieldLabel htmlFor={id}>{t('exams.fields.closesAt')}</FieldLabel>
      <Input
        id={id}
        type="datetime-local"
        max={LAST_TIME}
        required={!exam.practice}
        disabled={exam.practice}
        aria-invalid={issue !== null}
        aria-describedby={issue ? `${id}-error` : undefined}
        value={form.closesAt}
        onChange={(e) => onChange(e.target.value)}
      />
      {issue && <FieldError id={`${id}-error`}>{t(`exams.validation.${issue}`)}</FieldError>}
    </Field>
  );
}

/** Close now is for an exam that is open; a draft that opens later can't be closed (api.md #15 rule 5). */
export function CloseNowButton({
  exam,
  settings,
}: {
  exam: Exam;
  settings: ReturnType<typeof useExamSettings>;
}) {
  const { t } = useTranslation();
  const { serverNow, saving } = settings;
  const canClose =
    !exam.practice &&
    (exam.state === 'open' ||
      (exam.state === 'draft' && serverNow !== null && Date.parse(exam.opensAt) <= serverNow));
  if (!canClose) return null;
  const label = (
    <>
      <LockIcon aria-hidden="true" />
      {t('exams.closeNow')}
    </>
  );
  const disabled = serverNow === null || saving;
  // a draft has no students, and its closing time can still be changed
  if (exam.state === 'draft')
    return (
      <Button variant="destructive" disabled={disabled} onClick={settings.closeNow}>
        {label}
      </Button>
    );
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="destructive" disabled={disabled}>
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{t('exams.closeNowTitle')}</DialogTitle>
        <DialogDescription>{t('exams.closeNowNote')}</DialogDescription>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">
              <XIcon aria-hidden="true" />
              {t('common.cancel')}
            </Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="destructive" disabled={disabled} onClick={settings.closeNow}>
              {label}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SettingsMessages({
  exam,
  settings,
  saved,
}: {
  exam: Exam;
  settings: ReturnType<typeof useExamSettings>;
  /** The form's values are the server's: nothing was changed since the save. */
  saved: boolean;
}) {
  const { t } = useTranslation();
  const { update, close } = settings;
  return (
    <>
      {/* a draft has no students to hand in, so closing it is only a saved setting */}
      {(update.isSuccess || (close.isSuccess && exam.state === 'draft')) && saved && (
        <SavedAlert
          onClose={() => {
            update.reset();
            if (exam.state === 'draft') close.reset();
          }}
        >
          {t('exams.settingsSaveSuccess')}
        </SavedAlert>
      )}
      {close.isSuccess && exam.state === 'open' && (
        <Alert variant="success">{t('exams.closingNow', { count: LIMITS.graceMs / 60_000 })}</Alert>
      )}
    </>
  );
}
