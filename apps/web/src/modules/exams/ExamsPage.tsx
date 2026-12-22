import { CreateExamBody, type ExamState } from '@codemark/contracts';
import { EyeIcon } from '@phosphor-icons/react/dist/csr/Eye';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/csr/PencilSimple';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { cn } from 'cn';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { Badge, EXAM_STATE_BADGE } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api, errorKey } from '@/lib/api';
import { useMe } from '@/lib/me';
import {
  existsInLjubljana,
  formatLjubljanaDateTime,
  LAST_TIME,
  parseLjubljanaDateTime,
} from './dateTime';

type Sort = 'opening-newest' | 'opening-oldest' | 'title-asc' | 'title-desc';

/** What a professor does next with an exam in each state. */
const ACTION = {
  draft: { key: 'exams.edit', Icon: PencilSimpleIcon },
  scheduled: { key: 'exams.edit', Icon: PencilSimpleIcon },
  open: { key: 'exams.monitor', Icon: EyeIcon },
  closed: { key: 'review.open', Icon: PencilSimpleIcon },
  released: { key: 'review.open', Icon: PencilSimpleIcon },
} as const satisfies Record<ExamState, { key: string; Icon: unknown }>;

/** The select looks like an Input (components/ui/input.tsx). */
const SELECT_CLASS =
  'w-full rounded-lg border border-input bg-card px-3 py-[9px] text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11';

/** A label with its star; the star isn't in the label, so the field's name stays the same. */
function RequiredLabel({ htmlFor, children }: { htmlFor: string; children: string }) {
  return (
    <div className="flex gap-1">
      <FieldLabel htmlFor={htmlFor} className="leading-[1.2]">
        {children}
      </FieldLabel>
      <span aria-hidden="true" className="text-[13px] leading-[1.2] font-semibold">
        *
      </span>
    </div>
  );
}

export function ExamsPage() {
  const { t, i18n } = useTranslation();
  const { me } = useMe();
  const client = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [practice, setPractice] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('opening-newest');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['exams'],
    queryFn: () => api('exams.list', {}),
  });
  const create = useMutation({
    mutationFn: () =>
      api('exams.create', {
        body: {
          title,
          opensAt: parseLjubljanaDateTime(opensAt),
          closesAt: practice ? null : parseLjubljanaDateTime(closesAt),
          practice,
        },
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['exams'] });
      setDialogOpen(false);
    },
  });
  const opensAtSkipped = opensAt !== '' && !existsInLjubljana(opensAt);
  const closesAtSkipped = !practice && closesAt !== '' && !existsInLjubljana(closesAt);
  // The server refuses it with a message that names no field (#127), so the form says it first.
  const closesBeforeOpening =
    !practice &&
    opensAt !== '' &&
    closesAt !== '' &&
    !opensAtSkipped &&
    !closesAtSkipped &&
    Date.parse(parseLjubljanaDateTime(closesAt)) <= Date.parse(parseLjubljanaDateTime(opensAt));
  const filteredExams = (list.data?.exams ?? [])
    .filter((exam) =>
      exam.title
        .toLocaleLowerCase(i18n.language)
        .includes(search.trim().toLocaleLowerCase(i18n.language)),
    )
    .sort((a, b) => {
      if (sort === 'title-asc') return a.title.localeCompare(b.title, i18n.language);
      if (sort === 'title-desc') return b.title.localeCompare(a.title, i18n.language);
      const byOpening = Date.parse(a.opensAt) - Date.parse(b.opensAt);
      return sort === 'opening-newest' ? -byOpening : byOpening;
    });
  const pageCount = Math.max(1, Math.ceil(filteredExams.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleExams = filteredExams.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-3 sm:py-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-tight font-bold">{t('exams.title')}</h1>
        {me?.role === 'professor' && (
          <Dialog
            open={dialogOpen}
            onOpenChange={(open) => {
              if (create.isPending) return; // closed, it would hide the answer, and a second create could start
              setDialogOpen(open);
              if (!open) return;
              create.reset();
              setTitle('');
              setOpensAt('');
              setClosesAt('');
              setPractice(false);
            }}
          >
            <DialogTrigger asChild>
              <Button>
                <PlusIcon aria-hidden="true" />
                {t('exams.addExam')}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
              <form
                className="grid gap-4"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  create.mutate();
                }}
              >
                <DialogHeader className="gap-4">
                  <DialogTitle>{t('exams.addExam')}</DialogTitle>
                  <DialogDescription className="leading-[1.2]">
                    {t('exams.createNote')}
                  </DialogDescription>
                </DialogHeader>
                <Field>
                  <RequiredLabel htmlFor="exam-title">{t('exams.fields.examTitle')}</RequiredLabel>
                  <Input
                    id="exam-title"
                    required
                    maxLength={CreateExamBody.shape.title.maxLength!}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </Field>
                <Field orientation="horizontal">
                  <Checkbox
                    id="exam-practice"
                    checked={practice}
                    onCheckedChange={(checked) => setPractice(checked === true)}
                  />
                  <FieldLabel
                    htmlFor="exam-practice"
                    className="text-sm leading-[1.2] font-normal text-muted-foreground"
                  >
                    {t('exams.fields.practice')}
                  </FieldLabel>
                </Field>
                <Field data-invalid={opensAtSkipped}>
                  <RequiredLabel htmlFor="exam-opens-at">{t('exams.fields.opensAt')}</RequiredLabel>
                  <Input
                    id="exam-opens-at"
                    type="datetime-local"
                    required
                    max={LAST_TIME}
                    aria-invalid={opensAtSkipped}
                    aria-describedby={opensAtSkipped ? 'exam-opens-at-error' : undefined}
                    value={opensAt}
                    onChange={(e) => setOpensAt(e.target.value)}
                  />
                  {opensAtSkipped && (
                    <FieldError id="exam-opens-at-error">
                      {t('exams.validation.timeSkipped')}
                    </FieldError>
                  )}
                </Field>
                {!practice && (
                  <Field data-invalid={closesAtSkipped || closesBeforeOpening}>
                    <RequiredLabel htmlFor="exam-closes-at">
                      {t('exams.fields.closesAt')}
                    </RequiredLabel>
                    <Input
                      id="exam-closes-at"
                      type="datetime-local"
                      required
                      max={LAST_TIME}
                      aria-invalid={closesAtSkipped || closesBeforeOpening}
                      aria-describedby={
                        closesAtSkipped || closesBeforeOpening ? 'exam-closes-at-error' : undefined
                      }
                      value={closesAt}
                      onChange={(e) => setClosesAt(e.target.value)}
                    />
                    {closesAtSkipped && (
                      <FieldError id="exam-closes-at-error">
                        {t('exams.validation.timeSkipped')}
                      </FieldError>
                    )}
                    {closesBeforeOpening && (
                      <FieldError id="exam-closes-at-error">
                        {t('exams.validation.closingAfterOpening')}
                      </FieldError>
                    )}
                  </Field>
                )}
                {create.isError && <Alert>{t(errorKey(create.error))}</Alert>}
                <DialogFooter>
                  <DialogClose asChild>
                    <Button type="button" variant="secondary" disabled={create.isPending}>
                      <XIcon aria-hidden="true" />
                      {t('common.cancel')}
                    </Button>
                  </DialogClose>
                  <Button
                    type="submit"
                    disabled={
                      create.isPending ||
                      !title.trim() ||
                      !opensAt ||
                      (!practice && !closesAt) ||
                      opensAtSkipped ||
                      closesAtSkipped ||
                      closesBeforeOpening
                    }
                  >
                    <PlusIcon aria-hidden="true" />
                    {t('exams.create')}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </div>
      {create.isSuccess && <Alert variant="success">{t('exams.createSuccess')}</Alert>}

      {list.isLoading && <p className="text-[13px] text-muted-foreground">{t('common.loading')}</p>}
      {/* Not after a create: the new exam isn't in the list until it is loaded again. */}
      {list.data?.exams.length === 0 && !create.isSuccess && (
        <p className="text-sm leading-[1.2] text-muted-foreground">{t('exams.noExams')}</p>
      )}
      {list.data && list.data.exams.length > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="exam-search">{t('exams.search')}</FieldLabel>
              <Input
                id="exam-search"
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="exam-sort">{t('exams.sort')}</FieldLabel>
              <select
                id="exam-sort"
                className={SELECT_CLASS}
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value as Sort);
                  setPage(1);
                }}
              >
                <option value="opening-newest">{t('exams.sortOptions.openingNewest')}</option>
                <option value="opening-oldest">{t('exams.sortOptions.openingOldest')}</option>
                <option value="title-asc">{t('exams.sortOptions.titleAsc')}</option>
                <option value="title-desc">{t('exams.sortOptions.titleDesc')}</option>
              </select>
            </Field>
            <Field>
              <FieldLabel htmlFor="exam-page-size">{t('exams.pageSize')}</FieldLabel>
              <select
                id="exam-page-size"
                className={SELECT_CLASS}
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(1);
                }}
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
              </select>
            </Field>
          </div>
          <div className="flex flex-col gap-3">
            {visibleExams.map((exam) => {
              const { key, Icon } = ACTION[exam.state];
              return (
                <Link
                  key={exam.id}
                  to={`/exams/${exam.id}`}
                  className="flex flex-col gap-3 rounded-xl border bg-card px-5 py-4 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-col gap-1">
                      <strong className="text-base leading-[1.2] font-semibold break-words">
                        {exam.title}
                      </strong>
                      <span className="text-[13px] leading-[1.2] text-muted-foreground">
                        {formatLjubljanaDateTime(exam.opensAt).replace('T', ' ')}
                      </span>
                    </div>
                    <Badge variant={EXAM_STATE_BADGE[exam.state]}>
                      {t(`exams.states.${exam.state}`)}
                    </Badge>
                  </div>
                  <span className={cn(buttonVariants({ variant: 'outline' }), 'hover:bg-card')}>
                    <Icon aria-hidden="true" />
                    {t(key)}
                  </span>
                </Link>
              );
            })}
            {visibleExams.length === 0 && (
              <p className="text-sm text-muted-foreground">{t('exams.noExamsMatch')}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-muted-foreground">
              {t('exams.showingExams', {
                shown: visibleExams.length,
                total: filteredExams.length,
              })}
            </p>
            <div className="flex items-center gap-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                {t('exams.previousPage')}
              </Button>
              <span aria-live="polite" className="text-[13px]">
                {t('exams.pageIndicator', { page: currentPage, pages: pageCount })}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={currentPage === pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                {t('exams.nextPage')}
              </Button>
            </div>
          </div>
        </>
      )}
      {list.isError && <Alert>{t(errorKey(list.error))}</Alert>}
    </div>
  );
}
