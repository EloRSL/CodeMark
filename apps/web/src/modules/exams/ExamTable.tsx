import type { ExamSummary } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Badge, EXAM_STATE_BADGE } from '@/components/ui/badge';
import { Table, Td, Th } from '@/components/ui/table';
import { formatExamDateTime } from './dateTime';

/** The exams of a professor and of a student: the whole row is the link to the exam. */
export function ExamTable({ exams }: { exams: ExamSummary[] }) {
  const { t, i18n } = useTranslation();
  const when = (value: string) => formatExamDateTime(value, i18n.language);
  // on a phone each row stacks, and every value says what it is
  const cell =
    'max-sm:block max-sm:border-0 max-sm:py-0 max-sm:before:mr-1.5 max-sm:before:text-muted-foreground max-sm:before:content-[attr(data-label)]';

  return (
    <Table className="max-sm:block">
      <thead className="max-sm:sr-only">
        <tr>
          <Th>{t('exams.fields.title')}</Th>
          <Th>{t('exams.columns.opens')}</Th>
          <Th>{t('exams.columns.closes')}</Th>
          <Th>{t('exams.columns.state')}</Th>
        </tr>
      </thead>
      <tbody className="max-sm:block">
        {exams.map((exam) => (
          <tr
            key={exam.id}
            className="relative hover:bg-accent max-sm:block max-sm:border-b max-sm:py-3"
          >
            <Td className="pl-2 font-semibold break-words max-sm:block max-sm:border-0 max-sm:py-0 sm:w-full">
              <Link
                to={`/exams/${exam.id}`}
                className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
              >
                {exam.title}
              </Link>
            </Td>
            <Td
              data-label={`${t('exams.columns.opens')}:`}
              className={`${cell} sm:whitespace-nowrap max-sm:pl-2`}
            >
              {when(exam.opensAt)}
            </Td>
            <Td
              data-label={`${t('exams.columns.closes')}:`}
              className={`${cell} sm:whitespace-nowrap max-sm:pl-2`}
            >
              {exam.closesAt ? when(exam.closesAt) : t('exams.columns.never')}
            </Td>
            <Td className="max-sm:block max-sm:border-0 max-sm:py-0 max-sm:pl-2">
              <Badge variant={EXAM_STATE_BADGE[exam.state]}>
                {t(`exams.states.${exam.state}`)}
              </Badge>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
