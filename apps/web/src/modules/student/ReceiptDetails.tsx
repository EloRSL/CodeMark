import type { LateDecision, Receipt } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import { Details } from '@/components/ui/details';

/** A time of day in Ljubljana time, as on the receipts. */
export function receiptTime(at: string | number, language: string): string {
  return new Date(at).toLocaleTimeString(language, {
    timeZone: 'Europe/Ljubljana',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

type Props = {
  receipt: Receipt;
  /** Only for a late submission, and only once it is known (S31). */
  lateDecision?: LateDecision;
};

/** That the submission was late, and what the professor decided; nothing for one in time. */
export function LateNote({ receipt, lateDecision }: Props) {
  const { t } = useTranslation();
  if (!receipt.late) return null;
  return (
    <div className="w-full">
      <p className="text-sm font-semibold text-destructive">{t('student.submittedLate')}</p>
      {lateDecision && <p className="text-sm">{t(`student.lateDecision.${lateDecision}`)}</p>}
    </div>
  );
}

export function ReceiptDetails({
  receipt,
  lateDecision,
  folded = false,
}: Props & {
  /** In a list of receipts the codes are behind "Potrdilo". */
  folded?: boolean;
}) {
  const { t } = useTranslation();
  const codes = (
    <dl className="mt-1 space-y-1 text-xs text-muted-foreground">
      <div>
        <dt>{t('student.submissionId')}</dt>
        <dd className="font-mono break-all">{receipt.submissionId}</dd>
      </div>
      <div>
        <dt>{t('student.submissionHash')}</dt>
        <dd className="font-mono break-all">{receipt.sha256}</dd>
      </div>
    </dl>
  );

  return (
    <>
      <LateNote receipt={receipt} lateDecision={lateDecision} />
      {folded ? (
        <Details summary={t('student.receipt')} className="text-xs text-muted-foreground">
          {codes}
        </Details>
      ) : (
        codes
      )}
    </>
  );
}
