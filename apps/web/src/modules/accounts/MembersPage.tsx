import { EnrolmentNo, type SubmissionListMember } from '@codemark/contracts';
import { FloppyDiskIcon } from '@phosphor-icons/react/dist/csr/FloppyDisk';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { HeaderSlot } from '@/components/ui/app-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, Td, Th } from '@/components/ui/table';
import { ApiClientError, api, errorKey } from '@/lib/api';
import { usePageTitle } from '@/lib/pageTitle';

/** The exam's students by enrolment number, where the professor corrects a number (S2). */
export function MembersPage() {
  const { t } = useTranslation();
  const { examId = '' } = useParams();
  const list = useQuery({
    queryKey: ['submissions.list', examId],
    queryFn: () => api('submissions.list', { params: { examId } }),
  });
  // Only for the title in the header; a failure shows below like the list's own.
  const exam = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api('exams.get', { params: { examId } }),
  });
  const members = list.data?.members;
  const error = list.error ?? exam.error;
  usePageTitle(t('accounts.members.title'), exam.data?.exam.title);

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5 sm:py-2">
      <HeaderSlot back={`/exams/${encodeURIComponent(examId)}`} title={exam.data?.exam.title} />
      <h2 className="text-[28px] font-bold">{t('accounts.members.title')}</h2>
      {list.isLoading && <p className="text-[13px] text-muted-foreground">{t('common.loading')}</p>}
      {error && <Alert>{t(errorKey(error))}</Alert>}
      {members?.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('accounts.members.empty')}</p>
      )}
      {members && members.length > 0 && (
        <div className="rounded-xl border bg-card px-5 py-2">
          <Table className="[&_td]:border-b-0">
            <thead>
              <tr>
                <Th>{t('accounts.members.name')}</Th>
                <Th>{t('accounts.members.enrolmentNo')}</Th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <MemberRow key={member.userId} examId={examId} member={member} />
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </div>
  );
}

function MemberRow({ examId, member }: { examId: string; member: SubmissionListMember }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  // null until the professor types, so a reload shows the stored number, never an old one.
  const [edited, setEdited] = useState<string | null>(null);
  const enrolmentNo = edited ?? member.enrolmentNo ?? '';
  const update = useMutation({
    mutationFn: () =>
      api('members.update', { params: { examId, userId: member.userId }, body: { enrolmentNo } }),
    onSuccess: async (saved) => {
      // After the reload, so the field doesn't show the old number in between. A failed reload
      // shows as this row's error and keeps the typed number, instead of "Saved" next to the old one.
      await client.invalidateQueries(
        { queryKey: ['submissions.list', examId] },
        { throwOnError: true },
      );
      // Digits typed after Save stay; only the number just saved gives way to the stored one.
      setEdited((now) => (now === saved.enrolmentNo ? null : now));
    },
  });
  const errorId = `enrolment-error-${member.userId}`;

  return (
    <tr>
      <Td className="w-64 pt-5">{member.name}</Td>
      <Td>
        <form
          className="flex min-w-64 flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update.mutate();
          }}
        >
          <Input
            aria-label={t('accounts.members.enrolmentNoOf', { name: member.name })}
            aria-invalid={update.isError}
            aria-describedby={update.isError ? errorId : undefined}
            className="w-32"
            inputMode="numeric"
            maxLength={8}
            value={enrolmentNo}
            onChange={(event) => {
              setEdited(event.target.value);
              update.reset(); // an old error or "Saved" no longer fits the new number
            }}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={
              update.isPending ||
              enrolmentNo === member.enrolmentNo ||
              !EnrolmentNo.safeParse(enrolmentNo).success
            }
          >
            <FloppyDiskIcon aria-hidden="true" />
            {t('accounts.members.save')}
          </Button>
          {update.isError && (
            <p id={errorId} role="alert" className="text-[13px] text-destructive">
              {/* The general text tells a joining student to ask the professor; this is the professor. */}
              {update.error instanceof ApiClientError && update.error.code === 'ENROLMENT_TAKEN'
                ? t('accounts.members.enrolmentTaken')
                : t(errorKey(update.error))}
            </p>
          )}
          {/* Always present, so screen readers announce the text when it appears. */}
          <p role="status" className="text-[13px] text-primary-hover">
            {update.isSuccess && t('accounts.members.saved')}
          </p>
        </form>
      </Td>
    </tr>
  );
}
