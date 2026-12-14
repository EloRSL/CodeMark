import type { Receipt } from '@codemark/contracts';
import { sha256Hex } from '@codemark/core';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { errorKey } from '@/lib/api';
import { submitCode } from './submitCode';

export function SubmitCode({
  examId,
  taskId,
  version,
  timeIsUp,
  code,
  receipt,
  onSubmitted,
}: {
  examId: string;
  taskId: string;
  version: number;
  timeIsUp: boolean;
  code: string;
  receipt?: Receipt;
  onSubmitted: (receipt: Receipt) => void;
}) {
  const { t, i18n } = useTranslation();
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<ReturnType<typeof errorKey> | null>(null);
  const [hashCheck, setHashCheck] = useState<{
    code: string;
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
          setHashCheck({ code, sha256 });
        }
      },
      (error: unknown) => {
        console.error(error);
        if (active) {
          setHashCheck({ code, sha256: null });
        }
      },
    );

    return () => {
      active = false;
    };
  }, [code, hasReceipt]);

  async function submit() {
    if (
      submitting ||
      !window.confirm(t(timeIsUp ? 'student.submitLateConfirm' : 'student.submitConfirm'))
    ) {
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const result = await submitCode(examId, taskId, version, code, () => {
        setRetrying(true);
      });
      onSubmitted(result);
    } catch (error: unknown) {
      console.error(error);
      setError(errorKey(error));
    } finally {
      setSubmitting(false);
      setRetrying(false);
    }
  }

  return (
    <section className="space-y-3">
      <Button type="button" disabled={submitting} onClick={() => void submit()}>
        {t(submitting ? 'student.submitting' : 'student.submit')}
      </Button>

      {error && (
        <p role="alert" className="text-destructive">
          {t(error)}
        </p>
      )}

      {retrying && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('student.retryingSubmission')}
        </p>
      )}

      {receipt && hashCheck?.code !== code && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('student.checkingUnsubmittedChanges')}
        </p>
      )}

      {receipt &&
        hashCheck?.code === code &&
        (hashCheck.sha256 === null ? (
          <p role="alert" className="text-sm text-destructive">
            {t('student.codeHashUnavailable')}
          </p>
        ) : hashCheck.sha256 !== receipt.sha256 ? (
          <p role="status" className="text-sm text-destructive">
            {t('student.unsubmittedChanges')}
          </p>
        ) : null)}

      {receipt && (
        <div role="status" className="space-y-2 rounded-lg border p-3">
          <p className="font-medium">
            {t('student.submittedAt', {
              time: new Date(receipt.arrivedAt).toLocaleTimeString(i18n.language, {
                timeZone: 'Europe/Ljubljana',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
              }),
            })}
          </p>
          {receipt.late && <p className="text-sm text-destructive">{t('student.submittedLate')}</p>}
          <p className="text-sm">{t('student.submissionId')}</p>
          <p className="break-all font-mono text-sm">{receipt.submissionId}</p>

          <p className="text-sm">{t('student.submissionHash')}</p>
          <p className="break-all font-mono text-sm">{receipt.sha256}</p>
        </div>
      )}
    </section>
  );
}
