import * as React from 'react';
import { cn } from 'cn';

/** The plain panel of a page's section; `Card` below is shadcn's, with its own spacing. */
const PANEL = 'pt-5';

/** A section with its title: the same gap under every title. */
const SECTION = cn(PANEL, 'flex flex-col gap-3');

function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card"
      className={cn(
        cn('group/card flex flex-col gap-4 text-sm text-card-foreground', PANEL),
        className,
      )}
      {...props}
    />
  );
}

export { PANEL, SECTION, Card };
