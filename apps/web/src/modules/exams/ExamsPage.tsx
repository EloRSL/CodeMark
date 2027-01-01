import { CreateExamBody } from '@codemark/contracts';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, SavedAlert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api, errorKey } from '@/lib/api';
import { useMe } from '@/lib/me';
import { usePageTitle } from '@/lib/pageTitle';
import { existsInLjubljana, LAST_TIME, parseLjubljanaDateTime } from './dateTime';
import { ExamTable } from './ExamTable';
import { RequiredLabel, Select } from './formParts';

type Sort = 'opening-newest' | 'opening-oldest' | 'title-asc' | 'title-desc';

const PAGE_SIZE = 10;

export function ExamsPage() {
  const { t, i18n } = useTranslation();
  usePageTitle(t('exams.title'));
  const { me } = useMe();
  const client = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [practice, setPractice] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('opening-newest');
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
  const pageCount = Math.max(1, Math.ceil(filteredExams.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleExams = filteredExams.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <div className="flex max-w-[1200px] flex-col gap-6 sm:py-2">
      <div
        className={cn(
          'flex flex-wrap items-center gap-3',
          // with nothing under it, the button would be far from everything
          list.data?.exams.length === 0 ? 'flex-col items-start gap-4' : 'justify-between',
        )}
      >
        <h1 className="text-[28px] leading-tight font-bold">{t('exams.title')}</h1>
        {/* Not after a create: the new exam isn't in the list until it is loaded again. */}
        {list.data?.exams.length === 0 && !create.isSuccess && (
          <p className="text-sm text-muted-foreground">{t('exams.noExams')}</p>
        )}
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
            <DialogContent
              aria-describedby={undefined}
              className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
            >
              <form
                className="grid gap-4"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  create.mutate();
                }}
              >
                <DialogHeader>
                  <DialogTitle>{t('exams.addExam')}</DialogTitle>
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
      {create.isSuccess && (
        <SavedAlert onClose={create.reset}>{t('exams.createSuccess')}</SavedAlert>
      )}

      {list.isLoading && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {list.data && list.data.exams.length > 0 && (
        <>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <Field className="min-w-0 flex-1 basis-40">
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
              <Field className="w-auto max-sm:w-full">
                <FieldLabel htmlFor="exam-sort">{t('exams.sort')}</FieldLabel>
                <Select
                  id="exam-sort"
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
                </Select>
              </Field>
            </div>
            {visibleExams.length > 0 ? (
              <ExamTable exams={visibleExams} />
            ) : (
              <p className="text-sm text-muted-foreground">{t('exams.noExamsMatch')}</p>
            )}
          </div>
          {pageCount > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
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
                <span aria-live="polite" className="text-sm">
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
          )}
        </>
      )}
      {list.isError && <Alert>{t(errorKey(list.error))}</Alert>}
    </div>
  );
}
