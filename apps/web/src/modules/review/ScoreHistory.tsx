import type { Criterion, HistoryEntry, ScoreRecord } from '@codemark/contracts';
import { ClockIcon } from '@phosphor-icons/react/dist/csr/Clock';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Table, Td, Th } from '@/components/ui/table';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { formatExamDateTime } from '@/modules/exams/dateTime';

/** Who set each score and when (S35), newest first, as the server sends it. */
export function ScoreHistory({
  history,
  scoreRecords,
  criteria,
}: {
  history: HistoryEntry[];
  scoreRecords: ScoreRecord[];
  criteria: Criterion[];
}) {
  const { t, i18n } = useTranslation();
  if (history.length === 0) return null;
  const criterionName = (recordId: string) => {
    const record = scoreRecords.find((one) => one.id === recordId);
    return criteria.find((one) => one.id === record?.criterionId)?.name;
  };
  // the server names the two that aren't people (api.md #29)
  const actor = (name: string) =>
    name === 'Tests' ? t('review.actorTests') : name === 'AI' ? t('review.actorAi') : name;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary">
          <ClockIcon aria-hidden="true" />
          {t('review.history')}
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <DialogTitle>{t('review.history')}</DialogTitle>
        {criteria.map((criterion) => {
          const entries = history.filter(
            (entry) => criterionName(entry.scoreRecordId) === criterion.name,
          );
          if (entries.length === 0) return null;
          return (
            <Table key={criterion.id} className="[&_td]:border-b-0">
              <caption className="pb-1 text-left font-bold break-words">{criterion.name}</caption>
              <thead className="sr-only">
                <tr>
                  <Th>{t('review.historyWho')}</Th>
                  <Th>{t('review.points')}</Th>
                  <Th>{t('review.historyWhen')}</Th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry, index) => (
                  <tr key={index}>
                    <Td className="break-words">
                      {actor(entry.actorName)}
                      {/* a suggestion's note is only its source, which the actor already says */}
                      {entry.note && entry.newState !== 'suggested' && (
                        <span className="block text-xs text-muted-foreground">{entry.note}</span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">
                      {entry.newPoints !== null &&
                        t(
                          entry.newState === 'confirmed' ? 'review.confirmed' : 'review.suggested',
                          {
                            points: entry.newPoints,
                          },
                        )}
                    </Td>
                    <Td className="whitespace-nowrap text-muted-foreground">
                      {formatExamDateTime(entry.at, i18n.language)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          );
        })}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">
              <XIcon aria-hidden="true" />
              {t('student.close')}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
