import type { ExamSummary } from '@codemark/contracts';
import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretUpIcon } from '@phosphor-icons/react/dist/csr/CaretUp';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Badge, EXAM_STATE_BADGE } from '@/components/ui/badge';
import { Table, Td, Th } from '@/components/ui/table';
import { formatExamDateTime, formatExamDay, formatExamTime } from './dateTime';

export type ExamSort = 'opening-newest' | 'opening-oldest' | 'title-asc' | 'title-desc';

/**
 * The exams of a professor and of a student: the whole row is the link to the exam. With `sort`
 * (the professor's list), the title and day headers sort, and a closed exam says it waits for grading.
 */
export function ExamTable({
  exams,
  sort,
  onSort,
}: {
  exams: ExamSummary[];
  sort?: ExamSort;
  onSort?: (sort: ExamSort) => void;
}) {
  const { t, i18n } = useTranslation();
  const time = ({ opensAt, closesAt }: ExamSummary) => {
    const from = formatExamTime(opensAt);
    if (!closesAt) return t('exams.columns.from', { time: from });
    const sameDay =
      formatExamDay(opensAt, i18n.language) === formatExamDay(closesAt, i18n.language);
    return `${from}–${sameDay ? formatExamTime(closesAt) : formatExamDateTime(closesAt, i18n.language)}`;
  };
  // on a phone each row stacks, and every value says what it is
  const cell =
    'max-sm:block max-sm:py-0 max-sm:before:mr-1.5 max-sm:before:text-muted-foreground max-sm:before:content-[attr(data-label)] sm:whitespace-nowrap';
  const header = (label: string, first: ExamSort, second: ExamSort) => {
    if (!onSort) return <Th>{label}</Th>;
    const ascending = sort === 'title-asc' || sort === 'opening-oldest';
    const active = sort === first || sort === second;
    const Caret = ascending ? CaretUpIcon : CaretDownIcon;
    return (
      <Th aria-sort={active ? (ascending ? 'ascending' : 'descending') : undefined}>
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1 rounded-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onSort(sort === first ? second : first)}
        >
          {label}
          {active && <Caret aria-hidden="true" weight="fill" />}
        </button>
      </Th>
    );
  };

  return (
    <Table className="max-sm:block">
      <thead
        className={
          onSort
            ? 'max-sm:block max-sm:[&_th:not([aria-sort]):not(:has(button))]:sr-only'
            : 'max-sm:sr-only'
        }
      >
        <tr className={onSort ? 'max-sm:flex max-sm:bg-muted' : undefined}>
          {header(t('exams.fields.title'), 'title-asc', 'title-desc')}
          <Th>{t('exams.columns.state')}</Th>
          {header(t('exams.columns.day'), 'opening-newest', 'opening-oldest')}
          <Th>{t('exams.columns.time')}</Th>
        </tr>
      </thead>
      <tbody className="max-sm:block">
        {exams.map((exam) => {
          const toGrade = onSort !== undefined && exam.state === 'closed';
          return (
            <tr key={exam.id} className="relative hover:bg-accent! max-sm:block max-sm:py-3">
              <Td className="font-semibold break-words max-sm:block max-sm:py-0 sm:w-full">
                <Link
                  to={`/exams/${exam.id}`}
                  className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
                >
                  {exam.title}
                </Link>
              </Td>
              <Td className="whitespace-nowrap max-sm:block max-sm:py-0">
                <Badge variant={toGrade ? 'late' : EXAM_STATE_BADGE[exam.state]}>
                  {toGrade ? t('exams.toGrade') : t(`exams.states.${exam.state}`)}
                </Badge>
              </Td>
              <Td data-label={`${t('exams.columns.day')}:`} className={cell}>
                {formatExamDay(exam.opensAt, i18n.language)}
              </Td>
              <Td data-label={`${t('exams.columns.time')}:`} className={cell}>
                {time(exam)}
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
