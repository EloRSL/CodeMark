import type { ExamForProfessor } from '@codemark/contracts';
import { CopyIcon } from '@phosphor-icons/react/dist/csr/Copy';
import { FloppyDiskIcon } from '@phosphor-icons/react/dist/csr/FloppyDisk';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { PANEL } from '@/components/ui/card';
import { isClosed } from '@/lib/examState';
import {
  HiddenTestsCard,
  SubmissionCounts,
  SubmissionLists,
} from '@/modules/submissions/SubmissionLists';
import { CloseNowButton, closingTimeIssue, ClosingTimeField, SettingsMessages } from './closing';
import { formatExamDateTime, formatLjubljanaDateTime } from './dateTime';
import type { useExamSettings } from './useExamSettings';

const CARD = cn(PANEL, 'flex flex-col gap-3');

/**
 * The first tab of a published exam (A2): while it runs, the join code, the closing time and the
 * live list; after it, what counts in the grade and the list with the late submissions.
 */
export function ExamOverview({
  professor,
  settings,
  versions,
}: {
  professor: ExamForProfessor;
  settings: ReturnType<typeof useExamSettings>;
  /** The versions card, and the tasks in the grade once the exam is closed. */
  versions: ReactNode;
}) {
  const { exam } = professor;

  if (isClosed(exam.state))
    return (
      <div className="flex w-full max-w-[1200px] flex-col gap-6 [&>*:first-child]:border-t-0 [&>*:first-child]:pt-0">
        <SubmissionLists examId={exam.id} closesAt={exam.closesAt} closed />
        <HiddenTestsCard examId={exam.id} />
        {versions}
      </div>
    );

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
      <div className="flex min-w-0 flex-col gap-6 [&>*:first-child]:border-t-0 [&>*:first-child]:pt-0">
        <SubmissionCounts examId={exam.id} />
        <SubmissionLists examId={exam.id} closesAt={exam.closesAt} />
      </div>
      <div className="flex min-w-0 flex-col gap-6 [&>*:first-child]:border-t-0 [&>*:first-child]:pt-0">
        <JoinCode code={professor.joinCode} />
        <Times exam={exam} settings={settings} />
        {versions}
      </div>
    </div>
  );
}

function JoinCode({ code }: { code: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<'copied' | 'copyFailed' | null>(null);
  return (
    <div className={`${CARD} items-start`}>
      <p className="text-sm text-muted-foreground">{t('exams.joinCode')}</p>
      <code className="font-mono text-6xl font-bold break-all max-sm:text-4xl">{code}</code>
      <Button
        variant="secondary"
        onClick={() => {
          // Without HTTPS there is no clipboard at all, and the call itself throws.
          Promise.resolve()
            .then(() => navigator.clipboard.writeText(code))
            .then(
              () => setCopied('copied'),
              () => setCopied('copyFailed'),
            );
        }}
      >
        <CopyIcon aria-hidden="true" />
        {t('exams.overview.copyCode')}
      </Button>
      {/* in the page while empty: a live region that appears with its text may not be read */}
      <p role="status" className="text-sm text-primary-hover empty:sr-only">
        {copied && t(`exams.overview.${copied}`)}
      </p>
    </div>
  );
}

function Times({
  exam,
  settings,
}: {
  exam: ExamForProfessor['exam'];
  settings: ReturnType<typeof useExamSettings>;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const { form, serverNow, saving } = settings;
  const stored = exam.closesAt ? formatLjubljanaDateTime(exam.closesAt) : '';
  // Only the closing time is saved here, so it is checked against the stored opening time, not one
  // still unsaved on the Settings tab.
  const checked = form && { ...form, opensAt: formatLjubljanaDateTime(exam.opensAt) };
  // a practice exam has only this line, so it needs no section
  if (exam.practice)
    return (
      <p className="text-sm">
        {t('exams.overview.opensAt', { time: formatExamDateTime(exam.opensAt, i18n.language) })}
      </p>
    );
  return (
    <div className={CARD}>
      <p className="text-sm">
        {t('exams.overview.opensAt', { time: formatExamDateTime(exam.opensAt, i18n.language) })}
      </p>
      {!exam.practice && form && checked && (
        <>
          <ClosingTimeField
            id={`${id}-closes-at`}
            exam={exam}
            form={checked}
            serverNow={serverNow}
            onChange={(closesAt) => settings.setForm({ ...form, closesAt })}
          />
          <div className="flex flex-col items-start gap-3">
            <Button
              variant="outline"
              disabled={
                saving ||
                form.closesAt === stored ||
                closingTimeIssue(exam, checked, serverNow) !== null
              }
              onClick={settings.saveClosingTime}
            >
              <FloppyDiskIcon aria-hidden="true" />
              {t('exams.overview.saveClosing')}
            </Button>
            {/* apart from Save: one press closes the exam */}
            <div className="mt-6">
              <CloseNowButton exam={exam} settings={settings} />
            </div>
          </div>
          <SettingsMessages exam={exam} settings={settings} saved={form.closesAt === stored} />
        </>
      )}
    </div>
  );
}
