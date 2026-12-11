import type { Me } from '@codemark/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { ApiClientError, api, errorKey } from '@/lib/api';
import { ME_QUERY_KEY } from '@/lib/me';

/** The student's exams and the join form (flows.md section 3, steps 1 and 2). */
export function StudentHomePage({ me }: { me: Me }) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState('');
  const [enrolmentNo, setEnrolmentNo] = useState('');
  const list = useQuery({ queryKey: ['exams'], queryFn: () => api('exams.list', {}) });
  const join = useMutation({
    // The form asks for the number only while the account has none (flows.md section 3, step 1).
    mutationFn: () =>
      api('exams.join', { body: { joinCode, enrolmentNo: me.enrolmentNo ?? enrolmentNo } }),
    onSuccess: ({ examId }) => {
      void client.invalidateQueries({ queryKey: ['exams'] });
      void client.invalidateQueries({ queryKey: ME_QUERY_KEY }); // the join may have set the number
      void navigate(`/exams/${examId}`);
    },
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <form
        className="grid gap-3 rounded border p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          join.mutate();
        }}
      >
        <h1 className="text-2xl font-semibold sm:col-span-3">{t('accounts.home.joinTitle')}</h1>
        <label className="space-y-1">
          <span className="block text-sm">{t('accounts.home.joinCode')}</span>
          <input
            className="w-full rounded border px-3 py-2"
            autoComplete="off"
            // JoinExamBody's limits; the browser names the problem next to the field.
            required
            minLength={4}
            maxLength={32}
            value={joinCode}
            onChange={(event) => setJoinCode(event.target.value)}
          />
        </label>
        {me.enrolmentNo === null && (
          <label className="space-y-1">
            <span className="block text-sm">{t('accounts.home.enrolmentNo')}</span>
            <input
              className="w-full rounded border px-3 py-2"
              inputMode="numeric"
              maxLength={8}
              value={enrolmentNo}
              onChange={(event) => setEnrolmentNo(event.target.value)}
            />
          </label>
        )}
        <Button
          type="submit"
          disabled={join.isPending || (me.enrolmentNo === null && !/^\d{8}$/.test(enrolmentNo))}
        >
          {t('accounts.home.join')}
        </Button>
        {join.isError && (
          <p role="alert" className="text-sm text-destructive sm:col-span-3">
            {/* For a join, NOT_FOUND means the code (api.md #7). */}
            {join.error instanceof ApiClientError && join.error.code === 'NOT_FOUND'
              ? t('accounts.home.codeNotFound')
              : t(errorKey(join.error))}
          </p>
        )}
      </form>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t('accounts.home.myExams')}</h2>
        {list.isLoading && <p>{t('common.loading')}</p>}
        {list.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t(errorKey(list.error))}
          </p>
        )}
        {list.data?.exams.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('accounts.home.noExams')}</p>
        )}
        {list.data?.exams.map((exam) => (
          <Link
            key={exam.id}
            to={`/exams/${exam.id}`}
            className="block rounded border p-4 hover:bg-accent"
          >
            <div className="flex justify-between gap-3">
              <strong>{exam.title}</strong>
              <span className="text-sm">{t(`exams.states.${exam.state}`)}</span>
            </div>
            <div className="text-sm text-muted-foreground">
              {new Date(exam.opensAt).toLocaleString(i18n.language, {
                timeZone: 'Europe/Ljubljana',
              })}
            </div>
          </Link>
        ))}
      </section>
    </div>
  );
}
