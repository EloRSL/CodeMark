import type { AiDraftResponse, DraftPart } from '@codemark/contracts';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { NotePencilIcon } from '@phosphor-icons/react/dist/csr/NotePencil';
import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { errorKey } from '@/lib/api';

/** Saves the draft, then asks the AI for a task's rubric or tests (api.md #34). */
export type RequestDraft = (part: DraftPart) => Promise<AiDraftResponse>;

/**
 * One AI draft of a section of a task (S45): the professor asks for it, changes it, and accepts or
 * rejects it. Nothing reaches the task before the accept.
 * shortcut: the draft lives here, so opening another task drops it; keep it higher up if that costs.
 */
export function AiDraft<T>({
  askLabel,
  disabled,
  load,
  note,
  onAccept,
  children,
}: {
  askLabel: string;
  disabled: boolean;
  load: () => Promise<T[]>;
  note: (number: number) => string;
  onAccept: (items: T[]) => void;
  children: (items: T[], setItems: (items: T[]) => void) => ReactNode;
}) {
  const { t } = useTranslation();
  const [items, setItems] = useState<T[] | null>(null);
  const ask = useMutation({ mutationFn: load, onSuccess: setItems });

  if (items === null)
    return (
      <>
        <Button
          type="button"
          variant="ghost"
          className="w-fit"
          disabled={disabled || ask.isPending}
          onClick={() => ask.mutate()}
        >
          <NotePencilIcon aria-hidden="true" />
          {askLabel}
        </Button>
        {ask.isPending && (
          <p role="status" className="text-sm text-muted-foreground">
            {t('aiDraft.pending')}
          </p>
        )}
        {ask.isError && <Alert>{t(errorKey(ask.error))}</Alert>}
      </>
    );

  return (
    <>
      <p className="mt-2 text-sm font-semibold">{note(items.length)}</p>
      {/* the draft's fields look and are named like the task's own: the group tells them apart */}
      <div
        role="group"
        aria-label={note(items.length)}
        className="flex flex-col gap-4 rounded-lg bg-muted/50 p-3"
      >
        {children(items, setItems)}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={items.length === 0}
          onClick={() => {
            onAccept(items);
            setItems(null);
          }}
        >
          <CheckIcon aria-hidden="true" />
          {t('aiDraft.accept')}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setItems(null)}>
          {t('aiDraft.reject')}
        </Button>
      </div>
    </>
  );
}
