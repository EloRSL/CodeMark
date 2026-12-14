import type { SubmissionListMember } from '@codemark/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { ApiClientError, api, errorKey } from '@/lib/api';

/** The exam's students by enrolment number, where the professor corrects a number (S2). */
export function MembersPage() {
  const { t } = useTranslation();
  const { examId = '' } = useParams();
  const list = useQuery({
    queryKey: ['submissions.list', examId],
    queryFn: () => api('submissions.list', { params: { examId } }),
  });
  const members = list.data?.members;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="outline" asChild>
          <Link to={`/exams/${examId}`}>{t('accounts.members.backToExam')}</Link>
        </Button>
        <h1 className="text-2xl font-semibold">{t('accounts.members.title')}</h1>
      </div>
      {list.isLoading && <p>{t('common.loading')}</p>}
      {list.isError && (
        <p role="alert" className="text-destructive">
          {t(errorKey(list.error))}
        </p>
      )}
      {members?.length === 0 && <p>{t('accounts.members.empty')}</p>}
      {members && members.length > 0 && (
        <table className="w-full text-left">
          <thead>
            <tr>
              <th className="py-2 pr-3">{t('accounts.members.name')}</th>
              <th className="py-2">{t('accounts.members.enrolmentNo')}</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <MemberRow key={member.userId} examId={examId} member={member} />
            ))}
          </tbody>
        </table>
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
    <tr className="border-t align-top">
      <td className="py-2 pr-3">{member.name}</td>
      <td className="py-2">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            update.mutate();
          }}
        >
          <input
            aria-label={t('accounts.members.enrolmentNoOf', { name: member.name })}
            aria-invalid={update.isError}
            aria-describedby={update.isError ? errorId : undefined}
            className="w-32 rounded border px-2 py-1"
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
            size="sm"
            variant="outline"
            disabled={
              update.isPending || enrolmentNo === member.enrolmentNo || !/^\d{8}$/.test(enrolmentNo)
            }
          >
            {t('accounts.members.save')}
          </Button>
          {update.isError && (
            <p id={errorId} role="alert" className="text-sm text-destructive">
              {/* The general text tells a joining student to ask the professor; this is the professor. */}
              {update.error instanceof ApiClientError && update.error.code === 'ENROLMENT_TAKEN'
                ? t('accounts.members.enrolmentTaken')
                : t(errorKey(update.error))}
            </p>
          )}
          {/* Always present, so screen readers announce the text when it appears. */}
          <p role="status" className="text-sm">
            {update.isSuccess && t('accounts.members.saved')}
          </p>
        </form>
      </td>
    </tr>
  );
}
