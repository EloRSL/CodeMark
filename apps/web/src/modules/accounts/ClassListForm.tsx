import { EnrolmentNo, LIMITS } from '@codemark/contracts';

import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import { UploadSimpleIcon } from '@phosphor-icons/react/dist/csr/UploadSimple';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { useMutation } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from 'cn';
import { Alert, SavedAlert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { PANEL } from '@/components/ui/card';
import { api, errorKey } from '@/lib/api';

/** A file the page won't send: the text says why. */
class FileProblem extends Error {
  constructor(
    readonly key: 'emptyFile' | 'invalidLine' | 'tooMany' | 'notUtf8' | 'unreadable',
    readonly line = 0,
  ) {
    super(key);
  }
}

/** The numbers of a file with one per line, each once. */
function numbersOf(text: string): string[] {
  // UTF-16 (Notepad's "Unicode") or binary would only show as a wrong first line
  if (/[\uFFFD\0]/.test(text)) throw new FileProblem('notUtf8');
  const numbers = new Set<string>();
  text.split(/\r\n?|\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) return;
    if (!EnrolmentNo.safeParse(line).success) throw new FileProblem('invalidLine', index + 1);
    numbers.add(line);
  });
  // an empty list would remove the stored one, which only the button may do
  if (numbers.size === 0) throw new FileProblem('emptyFile');
  if (numbers.size > LIMITS.classListMax) throw new FileProblem('tooMany');
  return [...numbers];
}

/** Uploads or removes the exam's class list (S3). The server has no way to read it back. */
export function ClassListForm({ examId }: { examId: string }) {
  const { t } = useTranslation();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [removed, setRemoved] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const save = useMutation({
    mutationFn: async (file: File | null) => {
      setRemoved(file === null);
      const text = await file?.text().catch((error: unknown) => {
        console.error(error);
        throw new FileProblem('unreadable');
      });
      const enrolmentNos = text === undefined ? [] : numbersOf(text);
      return api('exams.classList', { params: { examId }, body: { enrolmentNos } });
    },
  });
  const { error } = save;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className={cn(PANEL, 'flex w-full max-w-[720px] flex-col gap-4')}
    >
      <h2 id={`${id}-title`} className="text-base font-bold">
        {t('accounts.classList.title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('accounts.classList.note')}</p>
      <label htmlFor={`${id}-file`} className="text-sm font-semibold">
        {t('accounts.classList.file')}
      </label>
      <input
        ref={input}
        id={`${id}-file`}
        type="file"
        accept=".txt,text/plain"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ''; // the same file again is a new upload
          if (file) save.mutate(file);
        }}
      />
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" disabled={save.isPending} onClick={() => input.current?.click()}>
          <UploadSimpleIcon aria-hidden="true" />
          {t('accounts.classList.upload')}
        </Button>
        <Dialog open={removeOpen} onOpenChange={setRemoveOpen}>
          <DialogTrigger asChild>
            <Button variant="secondary" disabled={save.isPending}>
              {t('accounts.classList.remove')}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('accounts.classList.removeTitle')}</DialogTitle>
              <DialogDescription>{t('accounts.classList.removeConfirm')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="secondary">
                  <XIcon aria-hidden="true" />
                  {t('common.cancel')}
                </Button>
              </DialogClose>
              <Button
                variant="destructive"
                onClick={() => {
                  setRemoveOpen(false);
                  save.mutate(null);
                }}
              >
                <TrashIcon aria-hidden="true" />
                {t('accounts.classList.remove')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {error && (
        <Alert>
          {error instanceof FileProblem
            ? t(`accounts.classList.${error.key}`, { line: error.line, max: LIMITS.classListMax })
            : t(errorKey(error))}
        </Alert>
      )}
      {save.isSuccess && (
        <SavedAlert onClose={save.reset}>
          {removed
            ? t('accounts.classList.removed')
            : t('accounts.classList.saved', { count: save.data.count })}
        </SavedAlert>
      )}
    </section>
  );
}
