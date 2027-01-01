import type { ExamForProfessor } from '@codemark/contracts';
import { isClosed } from '@/lib/examState';
import { ChartBarIcon } from '@phosphor-icons/react/dist/csr/ChartBar';
import { PaperPlaneTiltIcon } from '@phosphor-icons/react/dist/csr/PaperPlaneTilt';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { EyeIcon } from '@phosphor-icons/react/dist/csr/Eye';
import { FloppyDiskIcon } from '@phosphor-icons/react/dist/csr/FloppyDisk';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/csr/PencilSimple';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { UserCircleIcon } from '@phosphor-icons/react/dist/csr/UserCircle';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Badge, EXAM_STATE_BADGE } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatExamDateTime } from './dateTime';
import type { ExamTab } from './ExamEditor';

/** The band under the app's header: the exam's title and state, and what the professor can do (A2). */
export function ExamHeader({
  professor,
  tab,
  hasDraft,
  saving,
  saved,
  publishing,
  serverNow,
  onPreview,
  onStudents,
  onReview,
  onStatistics,
  onSaveDraft,
  onPublish,
}: {
  professor: ExamForProfessor;
  tab: ExamTab;
  hasDraft: boolean;
  saving: boolean;
  /** The draft was saved and hasn't changed since. */
  saved: boolean;
  publishing: boolean;
  /** Null until the first exams.status answer: then only the server checks the closing time. */
  serverNow: number | null;
  onPreview: () => void;
  onStudents: () => void;
  onReview: () => void;
  onStatistics: () => void;
  onSaveDraft: () => void;
  onPublish: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [publishOpen, setPublishOpen] = useState(false);
  const { exam, joinCode } = professor;
  const isDraft = exam.state === 'draft';
  const overview = tab === 'overview'; // it has the join code, and nothing of the draft
  const closed = isClosed(exam.state);
  const when = (value: string) => formatExamDateTime(value, i18n.language);
  // published now, the exam would be closed at once, and a closed exam never reopens
  const tooLate =
    exam.closesAt !== null && serverNow !== null && Date.parse(exam.closesAt) <= serverNow;

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
      <h1 className="min-w-0 text-xl font-bold break-words">{exam.title}</h1>
      <Badge size="lg" variant={EXAM_STATE_BADGE[exam.state]}>
        {t(`exams.states.${exam.state}`)}
      </Badge>
      {!isDraft && !overview && (
        <p className="flex items-baseline gap-2 text-sm text-muted-foreground">
          {t('exams.joinCode')}:{' '}
          <code className="font-mono text-base font-bold tracking-wider text-foreground">
            {joinCode}
          </code>
        </p>
      )}
      {/* always there and as wide without its text, so a save by itself doesn't move the page */}
      <p
        role="status"
        className="min-w-32 flex-1 text-right text-sm leading-4 text-primary-hover max-sm:min-w-full max-sm:text-left max-sm:empty:hidden"
      >
        {saved && t(isDraft ? 'exams.saveSuccess' : 'exams.changesSaved')}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {!overview && (
          <Button variant="secondary" disabled={!hasDraft} onClick={onPreview}>
            <EyeIcon aria-hidden="true" />
            {t('exams.preview')}
          </Button>
        )}
        {/* alone on the overview of a running exam: green, like Save draft */}
        {!isDraft && (
          <Button variant={overview && !closed ? 'outline' : 'secondary'} onClick={onStudents}>
            <UserCircleIcon aria-hidden="true" />
            {t('accounts.members.open')}
          </Button>
        )}
        {closed && (
          <Button variant="secondary" onClick={onStatistics}>
            <ChartBarIcon aria-hidden="true" />
            {t('statistics.open')}
          </Button>
        )}
        {closed && overview && (
          <Button variant="secondary" asChild>
            <a href={`/api/exams/${exam.id}/grades.csv`}>
              <DownloadSimpleIcon aria-hidden="true" />
              {t('exams.downloadCsv')}
            </a>
          </Button>
        )}
        {closed && (
          <Button onClick={onReview}>
            <PencilSimpleIcon aria-hidden="true" />
            {t(exam.state === 'released' ? 'results.title' : 'review.open')}
          </Button>
        )}
        {!closed && !overview && (
          <Button
            // a draft's main button is Publish, and the Settings tab has its own Save
            variant={!isDraft && tab === 'tasks' ? 'default' : 'outline'}
            disabled={saving || !hasDraft}
            onClick={onSaveDraft}
          >
            <FloppyDiskIcon aria-hidden="true" />
            {t(isDraft ? 'exams.saveDraft' : 'exams.saveChanges')}
          </Button>
        )}
        {isDraft && (
          <Button disabled={publishing || saving} onClick={() => setPublishOpen(true)}>
            <PaperPlaneTiltIcon aria-hidden="true" />
            {t('exams.publish')}
          </Button>
        )}
      </div>
      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('exams.publishTitle')}</DialogTitle>
            <DialogDescription>
              {exam.practice
                ? t('exams.publishNotePractice', { opens: when(exam.opensAt) })
                : t('exams.publishNote', {
                    opens: when(exam.opensAt),
                    closes: exam.closesAt ? when(exam.closesAt) : '',
                  })}
            </DialogDescription>
          </DialogHeader>
          {tooLate && <Alert>{t('exams.publishTooLate')}</Alert>}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                <XIcon aria-hidden="true" />
                {t('common.cancel')}
              </Button>
            </DialogClose>
            <Button
              type="button"
              disabled={publishing || saving || tooLate}
              onClick={() => {
                setPublishOpen(false);
                onPublish();
              }}
            >
              <PaperPlaneTiltIcon aria-hidden="true" />
              {t('exams.publish')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
