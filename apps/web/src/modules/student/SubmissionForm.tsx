import type { LateDecision, Receipt } from '@codemark/contracts';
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
import { ApiClientError, errorKey } from '@/lib/api';
import { ReceiptDetails, receiptTime } from './ReceiptDetails';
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
  lateDecision,
  onSubmitted,
  onFailed,
  onSubmittingChange,
  onRetryingChange,
  onExamClosed,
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
  /** The decision on `receipt`, when it is late and the decision is known. */
  lateDecision?: LateDecision;
  onSubmitted: (receipt: Receipt) => void;
  /** The page says so while the student is on another task, where this panel's error is hidden. */
  onFailed?: () => void;
  onSubmittingChange?: (submitting: boolean) => void;
  /** The page says so while the student is on another task, where this panel's note is hidden. */
  onRetryingChange?: (retrying: boolean) => void;
  /** The server says the exam is closed for this student, maybe finished in another tab (S53). */
  onExamClosed?: () => void;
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
    onSubmittingChange?.(true);
    setError(null);

    try {
      const result = await submitCode(examId, taskId, version, code, () => {
        setRetrying(true);
        onRetryingChange?.(true);
      });
      onSubmitted(result);
      setJustSubmitted(result);
    } catch (error: unknown) {
      console.error(error);
      setError(errorKey(error));
      onFailed?.();
      if (error instanceof ApiClientError && error.code === 'EXAM_CLOSED') onExamClosed?.();
    } finally {
      onSubmittingChange?.(false);
      onRetryingChange?.(false);
      setSubmitting(false);
      setRetrying(false);
    }
  }

  const submittedAt = (shown: Receipt) =>
    t('student.submittedAt', { time: receiptTime(shown.arrivedAt, i18n.language) });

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
          <ReceiptDetails receipt={receipt} lateDecision={lateDecision} />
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
                {t('student.deadline', { time: receiptTime(closesAt, i18n.language) })}
              </p>
            )}
            <ReceiptDetails receipt={justSubmitted} />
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
