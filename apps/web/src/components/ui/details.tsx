import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { cn } from 'cn';
import type { ComponentProps, ReactNode } from 'react';

/** A part of a page that folds: one line with a caret, and what it opens. */
export function Details({
  summary,
  className,
  children,
  ...props
}: ComponentProps<'details'> & { summary: ReactNode }) {
  return (
    <details className={cn('group', className)} {...props}>
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 py-1 max-sm:min-h-11 [&::-webkit-details-marker]:hidden">
        <CaretRightIcon aria-hidden="true" className="shrink-0 group-open:rotate-90" />
        {summary}
      </summary>
      {children}
    </details>
  );
}
