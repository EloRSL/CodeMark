import { LIMITS } from '@codemark/contracts';
import { UploadSimpleIcon } from '@phosphor-icons/react/dist/csr/UploadSimple';
import { cn } from 'cn';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

type Problem = 'notText' | 'tooBig' | 'unreadable';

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
  const [problem, setProblem] = useState<Problem | null>(null);
  const [dragging, setDragging] = useState(false);
  // what the editor holds once the file is read, which may be later than the click or the drop
  const latest = useRef(code);
  latest.current = code;

  async function take(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    if (!file.name.toLowerCase().endsWith('.txt')) return setProblem('notText');
    if (file.size > LIMITS.codeBytes) return setProblem('tooBig');
    try {
      const text = await file.text();
      const current = latest.current;
      if (current.trim() && current !== text && !window.confirm(t('student.upload.replace')))
        return;
      onCode(text);
    } catch (error: unknown) {
      console.error(error);
      setProblem('unreadable');
    }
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
        <Button type="button" variant="ghost" size="sm" onClick={() => input.current?.click()}>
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
    </div>
  );
}
