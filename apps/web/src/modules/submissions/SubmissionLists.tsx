import { LIMITS, type LateDecision, type SubmissionListMember } from '@codemark/contracts';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from 'cn';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PANEL } from '@/components/ui/card';
import { Table, Td, Th } from '@/components/ui/table';
import { api, ApiClientError, errorKey } from '@/lib/api';
import { formatExamDateTime } from '@/modules/exams/dateTime';
import { receiptTime } from '@/modules/student/ReceiptDetails';

const CARD = PANEL;

type LateRow = {
  submissionId: string;
  name: string;
  number: number;
  arrivedAt: string;
  state: LateDecision;
};

const submittedTasks = (member: SubmissionListMember) =>
  member.tasks.filter((task) => task.submissions > 0).length;

/**
 * Polled until the exam closes; after that it loads with the page and when the tab is shown again.
 * Each read grows with the exam, and D1's day has 5 million rows (CAP-8).
 */
function useSubmissionList(examId: string, closed: boolean) {
  return useQuery({
    queryKey: ['submissions.list', examId],
    queryFn: () => api('submissions.list', { params: { examId } }),
    refetchInterval: !closed && LIMITS.pollIntervalMs,
  });
}

/** How many joined and how much they submitted; nothing while there is nobody to count. */
export function SubmissionCounts({ examId }: { examId: string }) {
  const { t } = useTranslation();
  const members = useSubmissionList(examId, false).data?.members;
  if (!members?.length) return null;
  const done = members.reduce((sum, member) => sum + submittedTasks(member), 0);
  const total = members.reduce((sum, member) => sum + member.tasks.length, 0);
  const allDone = members.filter(
    (member) => member.tasks.length > 0 && submittedTasks(member) === member.tasks.length,
  ).length;
  return (
    <div className={CARD}>
      <p className="font-bold">{t('submissions.list.joined', { count: members.length })}</p>
      <p>{t('submissions.list.allDone', { count: allDone })}</p>
      <p>{t('submissions.list.tasksDone', { done, total })}</p>
    </div>
  );
}

/** Who ran the hidden tests of a closed exam (S44); nothing while there is nothing to check. */
export function HiddenTestsCard({ examId }: { examId: string }) {
  const { t } = useTranslation();
  const data = useSubmissionList(examId, true).data;
  const counted = data?.members
    .flatMap((member) => member.tasks)
    .filter((task) => task.countedSubmissionId !== null);
  if (!data || !counted?.length) return null;
  const [first, second] = data.checkedBy;
  return (
    <section className={cn(CARD, 'space-y-1 text-sm')}>
      <h2 className="text-base font-bold">{t('submissions.hiddenTests.title')}</h2>
      <p>{t(`submissions.hiddenTests.${second ? 'both' : (first ?? 'none')}`)}</p>
      {first && counted.some((task) => !task.checked) && (
        <p>{t('submissions.hiddenTests.waiting')}</p>
      )}
    </section>
  );
}

/**
 * The live list of an exam (S31): who submitted what and who finished, and the late submissions
 * to accept or reject.
 */
export function SubmissionLists({
  examId,
  closesAt,
  closed = false,
}: {
  examId: string;
  closesAt: string | null;
  closed?: boolean;
}) {
  const { t } = useTranslation();
  const list = useSubmissionList(examId, closed);
  const members = list.data?.members;

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-6',
        // the first on the closed exam's page: nothing to separate it from
        closed && '[&>*:first-child]:border-t-0 [&>*:first-child]:pt-0',
      )}
    >
      {list.isError && <Alert>{t(errorKey(list.error))}</Alert>}
      {list.isLoading && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {members?.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('accounts.members.empty')}</p>
      )}
      {members && members.length > 0 && (
        <>
          <Late examId={examId} closesAt={closesAt} members={members} />
          <Students members={members} />
        </>
      )}
    </div>
  );
}

function Students({ members }: { members: SubmissionListMember[] }) {
  const { t, i18n } = useTranslation();
  const anyFinished = members.some((member) => member.finishedAt !== null);
  return (
    <section className={CARD}>
      <h2 className="text-base font-bold">{t('submissions.list.students')}</h2>
      <Table className="[&_td]:border-b-0">
        <thead>
          <tr>
            <Th>{t('submissions.list.student')}</Th>
            <Th>{t('submissions.list.enrolmentNo')}</Th>
            <Th>
              {t(
                anyFinished
                  ? 'submissions.list.submittedAndFinished'
                  : 'submissions.list.submitted',
              )}
            </Th>
          </tr>
        </thead>
        <tbody>
          {members.map((member) => (
            <tr key={member.userId}>
              <Td>{member.name}</Td>
              <Td>{member.enrolmentNo}</Td>
              <Td>
                {t('submissions.list.of', {
                  done: submittedTasks(member),
                  total: member.tasks.length,
                })}
                {member.finishedAt &&
                  `, ${t('submissions.list.finishedAt', { time: receiptTime(member.finishedAt, i18n.language) })}`}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}

const STATE_BADGE = { pending: 'late', accepted: 'open', rejected: 'closed' } as const;

function Late({
  examId,
  closesAt,
  members,
}: {
  examId: string;
  closesAt: string | null;
  members: SubmissionListMember[];
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  // shortcut: the list has only the waiting ones, so a decided row stays only until this tab or
  // page is left; show the older decisions once submissions.list returns them.
  const [decided, setDecided] = useState<LateRow[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const reload = () => client.invalidateQueries({ queryKey: ['submissions.list', examId] });
  const decide = useMutation({
    mutationFn: ({ row, decision }: { row: LateRow; decision: 'accepted' | 'rejected' }) =>
      api('submissions.lateDecision', {
        params: { submissionId: row.submissionId },
        body: { decision },
      }),
    onSuccess: (_, { row, decision }) => {
      setDecided((rows) => [...rows, { ...row, state: decision }]);
      heading.current?.focus(); // the pressed button is gone with its row's decision
      return reload();
    },
    onError: reload, // someone else decided it, or the list is old
  });

  const waiting = members.flatMap((member) =>
    member.tasks.flatMap((task, index) =>
      task.lateWaiting.map(({ submissionId, arrivedAt }) => ({
        submissionId,
        name: member.name,
        number: index + 1,
        arrivedAt,
        state: 'pending' as const,
      })),
    ),
  );
  const rows: LateRow[] = [
    ...waiting.filter((row) => !decided.some((d) => d.submissionId === row.submissionId)),
    ...decided,
  ].sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt));
  const conflict = decide.error instanceof ApiClientError && decide.error.code === 'CONFLICT';
  if (rows.length === 0 && !decide.isError) return null;

  return (
    <section className={CARD}>
      <h2 ref={heading} tabIndex={-1} className="text-base font-bold">
        {t('submissions.late.title')}
      </h2>
      {decide.isError && (
        <Alert className="my-2">
          {t(conflict ? 'submissions.late.alreadyDecided' : errorKey(decide.error))}
        </Alert>
      )}
      <Table className="[&_td]:border-b-0 [&_td]:align-middle">
        <thead>
          <tr>
            <Th>{t('submissions.list.student')}</Th>
            <Th>{t('submissions.late.task')}</Th>
            <Th>{t('submissions.late.arrived')}</Th>
            <Th>{t('submissions.late.state')}</Th>
            <Th>{t('submissions.late.decision')}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            // with the date: late work can arrive days after the exam
            const time = formatExamDateTime(row.arrivedAt, i18n.language);
            const names = { name: row.name, number: row.number, time };
            return (
              <tr key={row.submissionId}>
                <Td>{row.name}</Td>
                <Td className="whitespace-nowrap">
                  {t('submissions.late.taskNumber', { number: row.number })}
                </Td>
                <Td className="whitespace-nowrap">
                  {closesAt
                    ? t('submissions.late.afterClosing', {
                        time,
                        minutes: Math.round(
                          (Date.parse(row.arrivedAt) - Date.parse(closesAt)) / 60_000,
                        ),
                      })
                    : time}
                </Td>
                <Td>
                  <Badge variant={STATE_BADGE[row.state]}>
                    {t(`submissions.late.${row.state}`)}
                  </Badge>
                </Td>
                <Td>
                  {row.state === 'pending' && (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={t('submissions.late.acceptFor', names)}
                        disabled={decide.isPending}
                        onClick={() => decide.mutate({ row, decision: 'accepted' })}
                      >
                        <CheckIcon aria-hidden="true" />
                        {t('submissions.late.accept')}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={t('submissions.late.rejectFor', names)}
                        disabled={decide.isPending}
                        onClick={() => decide.mutate({ row, decision: 'rejected' })}
                      >
                        <XIcon aria-hidden="true" />
                        {t('submissions.late.reject')}
                      </Button>
                    </div>
                  )}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </section>
  );
}
