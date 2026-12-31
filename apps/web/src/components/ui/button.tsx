import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import { Slot } from 'radix-ui';

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent text-sm font-semibold whitespace-nowrap transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:border-transparent disabled:bg-muted disabled:text-disabled-foreground aria-disabled:pointer-events-none aria-disabled:border-transparent aria-disabled:bg-muted aria-disabled:text-disabled-foreground aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover',
        outline: 'border-muted-foreground bg-card text-foreground hover:bg-muted',
        secondary: 'border-border bg-card text-foreground hover:bg-muted',
        ghost: 'text-muted-foreground hover:bg-muted hover:text-foreground',
        destructive: 'border-destructive bg-card text-destructive hover:bg-destructive-bg',
        link: 'text-primary-hover underline-offset-4 hover:underline',
      },
      size: {
        // On a phone every tap target is at least 44 px high (DESIGN.md section 6).
        default: 'px-3.5 py-[9px] max-sm:min-h-11',
        sm: "px-2.5 py-1.5 text-sm max-sm:min-h-11 [&_svg:not([class*='size-'])]:size-3.5",
        icon: 'size-9 max-sm:size-11',
        'icon-sm': 'size-8 max-sm:size-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  disabled,
  onClick,
  onFocus,
  onBlur,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : 'button';
  // The browser takes the focus from a button that turns off, such as Run public tests while it
  // runs, and whoever uses the keyboard loses their place. It only looks and acts off until then.
  const [focused, setFocused] = React.useState(false);
  const held = !asChild && disabled && focused;

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      disabled={held ? undefined : disabled}
      aria-disabled={held || undefined}
      // preventDefault: a submit button must not send its form either
      onClick={held ? (event) => event.preventDefault() : onClick}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        // still the page's active element: the user only went to another window, and comes back to it
        if (document.activeElement !== event.currentTarget) setFocused(false);
        onBlur?.(event);
      }}
      {...props}
    />
  );
}

export { Button, buttonVariants };
