import { LIMITS } from '@codemark/contracts';
import { UploadSimpleIcon } from '@phosphor-icons/react/dist/csr/UploadSimple';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { cn } from 'cn';
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Problem = 'notText' | 'notUtf8' | 'tooBig' | 'unreadable';

const hasFile = (event: DragEvent) => event.dataTransfer.types.includes('Files');

/**
 * The editor's header and the editor, which takes a `.txt` file from a button or a drop (S13). It
 * asks before the file replaces code.
 */
export function CodeFileDrop({
  code,
  onCode,
  header,
  children,
}: {
  code: string;
  onCode: (code: string) => void;
  header: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // the file waiting for the answer to "replace the code?"
  const [asked, setAsked] = useState<{ name: string; text: string } | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [dragging, setDragging] = useState(false);
  // what the editor holds once the file is read, which may be later than the click or the drop
  const latest = useRef(code);
  latest.current = code;

  // a file dropped next to the editor would otherwise open in the tab, in place of the exam
  useEffect(() => {
    const ignore = (event: globalThis.DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    window.addEventListener('dragover', ignore);
    window.addEventListener('drop', ignore);
    return () => {
      window.removeEventListener('dragover', ignore);
      window.removeEventListener('drop', ignore);
    };
  }, []);

  async function take(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    if (!file.name.toLowerCase().endsWith('.txt')) return setProblem('notText');
    if (file.size > LIMITS.codeBytes) return setProblem('tooBig');
    let read: string;
    try {
      read = await file.text();
    } catch (error: unknown) {
      console.error(error);
      return setProblem('unreadable');
    }
    // UTF-16 or binary: replacing the code with it, autosave would then overwrite the good copy
    if (read.includes('\uFFFD') || read.includes('\0')) return setProblem('notUtf8');
    // the editor shows \n only, and the submission and its SHA-256 must be what it shows
    const text = read.replace(/\r\n?/g, '\n');
    const current = latest.current;
    if (current.trim() && current !== text) return setAsked({ name: file.name, text });
    onCode(text);
  }

  return (
    <div
      className={cn(dragging && 'bg-accent')}
      onDragOver={(event) => {
        if (!hasFile(event)) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false);
      }}
      // before the editor, which would insert the file's text at the cursor without asking
      onDropCapture={(event) => {
        if (!hasFile(event)) return;
        event.preventDefault();
        event.stopPropagation();
        setDragging(false);
        void take(event.dataTransfer.files[0]);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-3 pb-1">
        {header}
        <Button
          ref={button}
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => input.current?.click()}
        >
          <UploadSimpleIcon aria-hidden="true" />
          {t('student.upload.button')}
        </Button>
        <input
          ref={input}
          type="file"
          accept=".txt,text/plain"
          hidden
          onChange={(event) => {
            void take(event.target.files?.[0]);
            event.target.value = ''; // the same file again is a new choice
          }}
        />
      </div>
      {problem && <Alert className="mx-5 w-auto">{t(`student.upload.${problem}`)}</Alert>}
      {children}
      <Dialog open={asked !== null} onOpenChange={(open) => !open && setAsked(null)}>
        <DialogContent
          // opened without a trigger, so the dialog doesn't know where the focus goes back to
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            button.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('student.upload.replaceTitle')}</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {t('student.upload.replace', { file: asked?.name })}
            </DialogDescription>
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
                if (asked) onCode(asked.text);
                setAsked(null);
              }}
            >
              {t('student.upload.replaceConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
