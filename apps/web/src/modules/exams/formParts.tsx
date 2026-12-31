import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import type { ComponentProps } from 'react';
import { FieldLabel } from '@/components/ui/field';
import { cn } from 'cn';

/** The select looks like an Input (components/ui/input.tsx). */
export const SELECT_CLASS =
  'w-full rounded-lg border border-input bg-card px-3 py-[9px] text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive disabled:cursor-not-allowed disabled:bg-muted disabled:text-disabled-foreground max-sm:min-h-11';

/** A label with its star; the star isn't in the label, so the field's name stays the same. */
export function RequiredLabel({ htmlFor, children }: { htmlFor: string; children: string }) {
  return (
    <div className="flex gap-1">
      <FieldLabel htmlFor={htmlFor} className="leading-[1.2]">
        {children}
      </FieldLabel>
      <span aria-hidden="true" className="text-sm leading-[1.2] font-semibold">
        *
      </span>
    </div>
  );
}

/** A select with the design's thin chevron instead of the browser's arrow. */
export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <div className="relative">
      <select className={cn(SELECT_CLASS, 'appearance-none pr-9', className)} {...props} />
      <CaretDownIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}
