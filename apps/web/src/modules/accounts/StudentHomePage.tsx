import { EnrolmentNo, JoinExamBody, type Me } from '@codemark/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Badge, EXAM_STATE_BADGE } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiClientError, api, errorKey } from '@/lib/api';
import { ME_QUERY_KEY } from '@/lib/me';
import { usePageTitle } from '@/lib/pageTitle';
import { formatExamDateTime } from '@/modules/exams/dateTime';

const refusesNumber = (error: unknown) =>
  error instanceof ApiClientError &&
  (error.code === 'ENROLMENT_NOT_LISTED' || error.code === 'ENROLMENT_TAKEN');

/** The student's exams and the join form (flows.md section 3, steps 1 and 2; Figma A5). */
export function StudentHomePage({ me }: { me: Me }) {
  const { t, i18n } = useTranslation();
  usePageTitle(t('accounts.home.myExams'));
  const client = useQueryClient();
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState('');
  const [enrolmentNo, setEnrolmentNo] = useState('');
  // set once the server refuses the account's number, so the student can correct it (#133)
  const [correcting, setCorrecting] = useState(false);
  const askNumber = me.enrolmentNo === null || correcting;
  const numberField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (correcting) numberField.current?.focus();
  }, [correcting]);
  const number = askNumber ? enrolmentNo : me.enrolmentNo;
  const list = useQuery({ queryKey: ['exams'], queryFn: () => api('exams.list', {}) });
  const join = useMutation({
    // The form asks for the number while the account has none (flows.md section 3, step 1), and
    // again when the server refuses it.
    mutationFn: () => api('exams.join', { body: { joinCode, enrolmentNo: number ?? '' } }),
    onError: (error) => {
      if (!askNumber && refusesNumber(error)) {
        setEnrolmentNo(me.enrolmentNo ?? '');
        setCorrecting(true);
      }
    },
    onSuccess: ({ examId }) => {
      void client.invalidateQueries({ queryKey: ['exams'] });
      void client.invalidateQueries({ queryKey: ME_QUERY_KEY }); // the join may have set the number
      void navigate(`/exams/${examId}`);
    },
  });

  // The error belongs to the field it is about; another one, such as a lost connection, to neither.
  const codeUnknown = join.error instanceof ApiClientError && join.error.code === 'NOT_FOUND';
  const numberRefused = refusesNumber(join.error);

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-5 sm:py-2">
      <Card className="gap-4 p-6">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            join.mutate();
          }}
        >
          <h1 className="text-2xl leading-[1.2] font-bold">{t('accounts.home.joinTitle')}</h1>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field className="sm:w-[360px]">
              <FieldLabel htmlFor="join-code">{t('accounts.home.joinCode')}</FieldLabel>
              <Input
                id="join-code"
                aria-invalid={codeUnknown}
                aria-describedby={codeUnknown ? 'join-error' : undefined}
                autoComplete="off"
                // JoinExamBody's limits; the browser names the problem next to the field.
                required
                minLength={JoinExamBody.shape.joinCode.minLength!}
                maxLength={JoinExamBody.shape.joinCode.maxLength!}
                value={joinCode}
                onChange={(event) => setJoinCode(event.target.value)}
              />
            </Field>
            {askNumber && (
              <Field className="sm:w-[280px]">
                <FieldLabel htmlFor="enrolment-no">{t('accounts.home.enrolmentNo')}</FieldLabel>
                <Input
                  ref={numberField}
                  id="enrolment-no"
                  aria-invalid={numberRefused}
                  aria-describedby={numberRefused ? 'join-error' : undefined}
                  inputMode="numeric"
                  maxLength={8}
                  value={enrolmentNo}
                  onChange={(event) => setEnrolmentNo(event.target.value)}
                />
              </Field>
            )}
            <Button
              type="submit"
              disabled={
                join.isPending || (askNumber && !EnrolmentNo.safeParse(enrolmentNo).success)
              }
            >
              <PlusIcon aria-hidden="true" />
              {t('accounts.home.join')}
            </Button>
          </div>
          {join.isError && (
            <Alert id="join-error">
              {/* For a join, NOT_FOUND means the code (api.md #7). */}
              {codeUnknown ? t('accounts.home.codeNotFound') : t(errorKey(join.error))}
              {numberRefused && <p>{t('accounts.home.checkNumber')}</p>}
            </Alert>
          )}
        </form>
      </Card>

      <section className="flex flex-col gap-5">
        <h2 className="text-lg leading-[1.2] font-bold">{t('accounts.home.myExams')}</h2>
        {list.isLoading && (
          <p className="text-[13px] text-muted-foreground">{t('common.loading')}</p>
        )}
        {list.isError && <Alert>{t(errorKey(list.error))}</Alert>}
        {list.data?.exams.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('accounts.home.noExams')}</p>
        )}
        {list.data?.exams.map((exam) => (
          <Link
            key={exam.id}
            to={`/exams/${exam.id}`}
            className="flex items-center gap-3 rounded-xl border bg-card px-5 py-4 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-base leading-[1.2] font-semibold break-words">
                {exam.title}
              </span>
              <span className="text-[13px] leading-[1.2] text-muted-foreground">
                {formatExamDateTime(exam.opensAt, i18n.language)}
              </span>
            </span>
            <Badge variant={EXAM_STATE_BADGE[exam.state]}>{t(`exams.states.${exam.state}`)}</Badge>
            <CaretRightIcon
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
          </Link>
        ))}
      </section>
    </div>
  );
}
