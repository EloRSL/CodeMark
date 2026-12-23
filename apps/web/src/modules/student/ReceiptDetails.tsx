import type { LateDecision, Receipt } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';

/** A time of day in Ljubljana time, as on the receipts. */
export function receiptTime(at: string | number, language: string): string {
  return new Date(at).toLocaleTimeString(language, {
    timeZone: 'Europe/Ljubljana',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

export function ReceiptDetails({
  receipt,
  lateDecision,
}: {
  receipt: Receipt;
  /** Only for a late submission, and only once it is known (S31). */
  lateDecision?: LateDecision;
}) {
  const { t } = useTranslation();

  return (
    <>
      {receipt.late && (
        <p className="text-sm font-semibold text-destructive">{t('student.submittedLate')}</p>
      )}
      {receipt.late && lateDecision && (
        <p className="text-sm">{t(`student.lateDecision.${lateDecision}`)}</p>
      )}
      <details className="text-[11px] text-muted-foreground">
        <summary className="w-fit cursor-pointer py-1 text-sm">
          {t('student.receiptDetails')}
        </summary>
        <dl className="space-y-1">
          <div>
            <dt>{t('student.submissionId')}</dt>
            <dd className="font-mono break-all">{receipt.submissionId}</dd>
          </div>
          <div>
            <dt>{t('student.submissionHash')}</dt>
            <dd className="font-mono break-all">{receipt.sha256}</dd>
          </div>
        </dl>
      </details>
    </>
  );
}
