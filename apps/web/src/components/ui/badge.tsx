import type { ExamState } from '@codemark/contracts';
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import { Slot } from 'radix-ui';

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 rounded-full border border-transparent px-3 py-[5px] text-[13px] leading-none font-bold whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3.5',
  {
    variants: {
      variant: {
        draft: 'bg-warning-bg text-warning',
        open: 'bg-accent text-primary-hover',
        closed: 'bg-muted text-muted-foreground',
        late: 'bg-warning-bg text-warning',
      },
      size: {
        default: '',
        lg: 'text-[15px]', // in the exam header
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
);

function Badge({
  className,
  variant,
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'span'> &
  Omit<VariantProps<typeof badgeVariants>, 'variant'> & {
    variant: NonNullable<VariantProps<typeof badgeVariants>['variant']>; // no default: a badge never guesses a state
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : 'span';

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  );
}

/** The badge of each exam state (DESIGN.md section 5); a scheduled exam isn't open yet, so it looks closed. */
const EXAM_STATE_BADGE = {
  draft: 'draft',
  scheduled: 'closed',
  open: 'open',
  closed: 'closed',
  released: 'open',
} as const satisfies Record<ExamState, string>;

export { Badge, badgeVariants, EXAM_STATE_BADGE };
