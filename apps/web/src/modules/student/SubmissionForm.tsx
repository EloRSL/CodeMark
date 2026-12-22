import type { Receipt } from '@codemark/contracts';
import { sha256Hex } from '@codemark/core';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/dist/csr/PaperPlaneRight';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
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
import { errorKey } from '@/lib/api';
import { submitCode } from './submitCode';

export function SubmitCode({
  examId,
  taskId,
  version,
  closesAt = null,
  timeIsUp,
  disabled = false,
  offScreen = false,
  code,
  receipt,
  onSubmitted,
  onFailed,
  onNext,
}: {
  examId: string;
  taskId: string;
  version: number;
  closesAt?: string | null;
  timeIsUp: boolean;
  disabled?: boolean;
  /** The page or this task is hidden: the dialogs, which sit outside the page, close with it. */
  offScreen?: boolean;
  code: string;
  receipt?: Receipt;
  onSubmitted: (receipt: Receipt) => void;
  /** The page says so while the student is on another task, where this panel's error is hidden. */
  onFailed?: () => void;
  onNext?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState<Receipt | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitButton = useRef<HTMLButtonElement>(null);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);
  const [hashCheck, setHashCheck] = useState<{
    sha256: string | null;
  } | null>(null);

  const hasReceipt = receipt !== undefined;

  useEffect(() => {
    if (!hasReceipt) {
      return;
    }

    let active = true;

    void sha256Hex(code).then(
      (sha256) => {
        if (active) {
          setHashCheck({ sha256 });
        }
      },
      (error: unknown) => {
        console.error(error);
        if (active) {
          setHashCheck({ sha256: null });
        }
      },
    );

    return () => {
      active = false;
    };
  }, [code, hasReceipt]);

  // closed for good, so neither comes back later
  if (asking && (disabled || offScreen)) setAsking(false);
  if (justSubmitted && offScreen) setJustSubmitted(null);

  // the confirm dialog couldn't give the focus back to the button while it was disabled
  useEffect(() => {
    if (error && !submitting && document.activeElement === document.body) {
      submitButton.current?.focus();
    }
  }, [error, submitting]);

  async function submit() {
    setAsking(false);

    if (disabled || submitting) {
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const result = await submitCode(examId, taskId, version, code, () => {
        setRetrying(true);
      });
      onSubmitted(result);
      setJustSubmitted(result);
    } catch (error: unknown) {
      console.error(error);
      setError(errorKey(error));
      onFailed?.();
    } finally {
      setSubmitting(false);
      setRetrying(false);
    }
  }

  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString(i18n.language, {
      timeZone: 'Europe/Ljubljana',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  const submittedAt = (shown: Receipt) => t('student.submittedAt', { time: time(shown.arrivedAt) });

  const receiptDetails = (shown: Receipt) => (
    <>
      {shown.late && (
        <p className="text-sm font-semibold text-destructive">{t('student.submittedLate')}</p>
      )}
      <dl className="space-y-1 text-[11px] text-muted-foreground">
        <div>
          <dt>{t('student.submissionId')}</dt>
          <dd className="font-mono break-all">{shown.submissionId}</dd>
        </div>
        <div>
          <dt>{t('student.submissionHash')}</dt>
          <dd className="font-mono break-all">{shown.sha256}</dd>
        </div>
      </dl>
    </>
  );

  return (
    <section className="space-y-2">
      {receipt &&
        hashCheck &&
        (hashCheck.sha256 === null ? (
          <Alert>{t('student.codeHashUnavailable')}</Alert>
        ) : hashCheck.sha256 !== receipt.sha256 ? (
          <Alert variant="warning" role="status">
            <p>{t('student.unsubmittedChanges')}</p>
          </Alert>
        ) : null)}

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogTrigger asChild>
          <Button
            ref={submitButton}
            type="button"
            className="min-h-11 w-full"
            disabled={submitting || disabled}
          >
            <PaperPlaneRightIcon aria-hidden="true" />
            {t(submitting ? 'student.submitting' : 'student.submit')}
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>{t('student.submit')}</DialogTitle>
          <DialogDescription>
            {t(timeIsUp ? 'student.submitLateConfirm' : 'student.submitConfirm')}
          </DialogDescription>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                <XIcon aria-hidden="true" />
                {t('common.cancel')}
              </Button>
            </DialogClose>
            <Button type="button" onClick={() => void submit()}>
              <PaperPlaneRightIcon aria-hidden="true" />
              {t('student.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="text-xs text-muted-foreground">{t('student.resubmitHint')}</p>

      {error && <Alert>{t(error)}</Alert>}

      {retrying && (
        <Alert variant="warning" role="status">
          <p>{t('student.retryingSubmission')}</p>
        </Alert>
      )}

      {receipt && (
        <div role="status" className="space-y-2 rounded-lg border p-3">
          <p className="font-semibold">{submittedAt(receipt)}</p>
          {receiptDetails(receipt)}
        </div>
      )}

      <Dialog
        open={justSubmitted !== null}
        onOpenChange={(open) => {
          if (!open) setJustSubmitted(null);
        }}
      >
        {justSubmitted && (
          <DialogContent
            aria-describedby={undefined}
            // this dialog has no trigger to give the focus back to
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              submitButton.current?.focus();
            }}
          >
            <DialogTitle>{submittedAt(justSubmitted)}</DialogTitle>
            {closesAt && (
              <p className="text-muted-foreground">
                {t('student.deadline', { time: time(closesAt) })}
              </p>
            )}
            {receiptDetails(justSubmitted)}
            <DialogFooter>
              {onNext ? (
                <Button
                  type="button"
                  onClick={() => {
                    setJustSubmitted(null);
                    onNext();
                  }}
                >
                  {t('student.nextTaskButton')}
                  <CaretRightIcon aria-hidden="true" />
                </Button>
              ) : (
                <DialogClose asChild>
                  <Button type="button">{t('student.close')}</Button>
                </DialogClose>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
