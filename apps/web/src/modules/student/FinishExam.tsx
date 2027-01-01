import type { LateDecision, Receipt } from '@codemark/contracts';
import { sha256Hex } from '@codemark/core';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { MinusCircleIcon } from '@phosphor-icons/react/dist/csr/MinusCircle';
import { FlagCheckeredIcon } from '@phosphor-icons/react/dist/csr/FlagCheckered';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { useMutation } from '@tanstack/react-query';
import { cn } from 'cn';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { STRIPED } from '@/components/ui/table';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { api, errorKey } from '@/lib/api';
import { formatExamDateTime } from '@/modules/exams/dateTime';
import { ReceiptDetails, receiptTime } from './ReceiptDetails';

interface FinishTask {
  id: string;
  title: string;
  code: string;
  receipt?: Receipt;
  /** The public tests' result for this code; null: not run for it. Absent without public tests. */
  tests?: { passed: number; total: number } | null;
}

/**
 * The "Finish exam" button and its overview, which is also the confirmation (S53): every task, and
 * which have no submission or have changes that weren't submitted.
 */
export function FinishExam({
  examId,
  tasks,
  disabled,
  onFinished,
}: {
  examId: string;
  tasks: FinishTask[];
  disabled: boolean;
  onFinished: (finishedAt: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  // by task id: true when the editor differs from the submission, null when that couldn't be checked
  const [changed, setChanged] = useState<ReadonlyMap<string, boolean | null> | null>(null);
  const finish = useMutation({
    mutationFn: () => api('exams.finish', { params: { examId } }),
    onSuccess: ({ finishedAt }) => onFinished(finishedAt),
  });

  async function compare() {
    setChanged(null);
    finish.reset();
    const entries = tasks.map(async ({ id, code, receipt }) => {
      if (!receipt) return [id, false] as const;
      try {
        return [id, (await sha256Hex(code)) !== receipt.sha256] as const;
      } catch (error: unknown) {
        console.error(error);
        return [id, null] as const; // the row says it couldn't be checked (G21)
      }
    });
    setChanged(new Map(await Promise.all(entries)));
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // closed while finishing, its answer and any error would go unseen
        if (!next && finish.isPending) return;
        setOpen(next);
        if (next) void compare();
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="secondary" disabled={disabled}>
          <FlagCheckeredIcon aria-hidden="true" />
          {t('student.finish.button')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogTitle>{t('student.finish.title')}</DialogTitle>
        {changed === null ? (
          <p className="text-muted-foreground">{t('common.loading')}</p>
        ) : (
          <ul className={STRIPED}>
            {tasks.map((task, index) => {
              // a task that a new version added while the dialog is open has nothing to compare
              const unsent = changed.has(task.id) ? changed.get(task.id) : false;
              const [Icon, colour] = !task.receipt
                ? [MinusCircleIcon, 'text-muted-foreground']
                : unsent === false
                  ? [CheckCircleIcon, 'text-primary']
                  : [WarningCircleIcon, 'text-destructive'];
              return (
                <li key={task.id} className="flex items-start gap-2.5 px-3 py-2.5">
                  <Icon aria-hidden="true" className={cn('mt-0.5 size-4.5 shrink-0', colour)} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold break-words">
                      {t('student.task', { number: index + 1 })}: {task.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {task.receipt
                        ? t('student.finish.submittedAt', {
                            time: receiptTime(task.receipt.arrivedAt, i18n.language),
                          })
                        : t('student.finish.notSubmitted')}
                    </span>
                    {unsent !== false && (
                      <span className="block text-xs font-semibold text-destructive">
                        {t(
                          unsent === null
                            ? 'student.codeHashUnavailable'
                            : 'student.unsubmittedChanges',
                        )}
                      </span>
                    )}
                  </span>
                  {task.tests !== undefined && (
                    <span
                      className={cn(
                        'shrink-0 text-xs',
                        task.tests && task.tests.passed < task.tests.total
                          ? 'font-semibold text-destructive'
                          : 'text-muted-foreground',
                      )}
                    >
                      {task.tests
                        ? t('student.finish.tests', {
                            passed: task.tests.passed,
                            total: task.tests.total,
                          })
                        : t('student.finish.notTested')}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <DialogDescription>{t('student.finish.warning')}</DialogDescription>
        {finish.isError && <Alert>{t(errorKey(finish.error))}</Alert>}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="secondary" disabled={finish.isPending}>
              <ArrowLeftIcon aria-hidden="true" />
              {t('student.finish.back')}
            </Button>
          </DialogClose>
          <Button
            type="button"
            variant="destructive"
            disabled={changed === null || finish.isPending || disabled}
            onClick={() => finish.mutate()}
          >
            <FlagCheckeredIcon aria-hidden="true" />
            {t('student.finish.button')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What a student who finished sees instead of the tasks: when, and their receipts. */
export function FinishedExam({
  finishedAt,
  tasks,
  lateDecisions,
}: {
  finishedAt: string;
  /** Undefined while the receipts are unknown: the page then lists no task. */
  tasks: Omit<FinishTask, 'code'>[] | undefined;
  lateDecisions: Record<string, LateDecision> | undefined;
}) {
  const { t, i18n } = useTranslation();

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-6">
      <p role="status" className="px-3 text-sm">
        {t('student.finish.done', { time: formatExamDateTime(finishedAt, i18n.language) })}
      </p>
      {tasks?.map((task, index) => (
        <section key={task.id} className="text-sm">
          <h2 className="bg-muted px-3 py-3 font-semibold break-words">
            {t('student.task', { number: index + 1 })}: {task.title}
          </h2>
          <div className="space-y-2 bg-card px-3 py-3">
            {task.receipt ? (
              <>
                <p className="font-semibold">
                  {t('student.submittedAt', {
                    time: receiptTime(task.receipt.arrivedAt, i18n.language),
                  })}
                </p>
                <ReceiptDetails
                  folded
                  receipt={task.receipt}
                  lateDecision={
                    lateDecisions && (lateDecisions[task.receipt.submissionId] ?? 'pending')
                  }
                />
              </>
            ) : (
              <p className="text-muted-foreground">{t('student.finish.notSubmitted')}</p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
