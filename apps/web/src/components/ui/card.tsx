import * as React from 'react';
import { cn } from 'cn';

/** The plain panel of a page's section; `Card` below is shadcn's, with its own spacing. */
const PANEL = 'rounded-xl border bg-card p-6 max-sm:p-4';

function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card"
      className={cn(
        'group/card flex flex-col gap-4 overflow-hidden rounded-xl border bg-card py-(--card-spacing) text-sm text-card-foreground [--card-spacing:--spacing(6)]',
        className,
      )}
      {...props}
    />
  );
}

export { PANEL, Card };
