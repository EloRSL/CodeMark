import type { ComponentProps } from 'react';
import { cn } from 'cn';

/** A table that scrolls sideways inside its card on a phone (DESIGN.md section 6). */
export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <div className="overflow-x-auto">
      <table className={cn('w-full border-collapse text-left text-sm', className)} {...props} />
    </div>
  );
}

export function Th({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      className={cn(
        'border-b py-3 pr-3 text-[13px] font-semibold text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

export function Td({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('border-b py-3 pr-3 align-top', className)} {...props} />;
}
