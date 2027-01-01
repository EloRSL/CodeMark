import type { ComponentProps } from 'react';
import { cn } from 'cn';

/** White and tinted rows in turn, instead of a line between them. Goes on the rows' parent. */
export const STRIPED = '*:odd:bg-card *:even:bg-secondary';

/** A table that scrolls sideways inside its card on a phone (DESIGN.md section 6). */
export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <div className="overflow-x-auto">
      <table
        className={cn(
          'w-full border-collapse text-left text-sm [&_tbody>tr]:bg-card [&_tbody>tr:nth-child(even)]:bg-secondary',
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function Th({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      className={cn('bg-muted px-3 py-3 text-sm font-semibold text-foreground', className)}
      {...props}
    />
  );
}

export function Td({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('px-3 py-3 align-top', className)} {...props} />;
}
