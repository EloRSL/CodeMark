import * as React from 'react';
import { cn } from 'cn';

/** The plain panel of a page's section; `Card` below is shadcn's, with its own spacing. */
const PANEL = 'border-t pt-5';

function Card({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card"
      className={cn(
        'group/card flex flex-col gap-4 border-t pt-5 text-sm text-card-foreground',
        className,
      )}
      {...props}
    />
  );
}

export { PANEL, Card };
