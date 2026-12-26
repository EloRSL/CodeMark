import * as React from 'react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';

const alertVariants = cva(
  "group/alert relative grid w-full gap-1 rounded-lg border border-transparent px-3.5 py-2.5 text-left text-sm font-semibold has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-2 *:[svg]:row-span-2 *:[svg]:translate-y-0.5 *:[svg]:text-current *:[svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        error: 'bg-destructive-bg text-destructive',
        warning: 'bg-warning-bg text-warning',
        success: 'bg-accent text-primary-hover',
      },
    },
    defaultVariants: {
      variant: 'error',
    },
  },
);

function Alert({
  className,
  variant = 'error',
  children,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  const Icon = variant === 'success' ? CheckCircleIcon : WarningIcon;
  return (
    <div
      data-slot="alert"
      role={variant === 'success' ? 'status' : 'alert'}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      <Icon aria-hidden="true" />
      {children}
    </div>
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        'font-semibold group-has-[>svg]/alert:col-start-2 [&_a]:underline [&_a]:underline-offset-3',
        className,
      )}
      {...props}
    />
  );
}

function AlertDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        'text-sm font-normal text-pretty [&_a]:underline [&_a]:underline-offset-3 [&_p:not(:last-child)]:mb-4',
        className,
      )}
      {...props}
    />
  );
}

/** How long a "saved" message stays before it closes itself (#196). */
const SAVED_MS = 5000;

/** A "saved" message: it closes after a few seconds, or with its x. */
function SavedAlert({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const { t } = useTranslation();
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const timer = setTimeout(() => close.current(), SAVED_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Alert
      variant="success"
      className="items-center has-[>svg]:grid-cols-[auto_1fr_auto] gap-y-0 *:[svg]:translate-y-0"
    >
      {children}
      <button
        type="button"
        aria-label={t('common.close')}
        className="-my-1 flex size-6 cursor-pointer items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:size-11"
        onClick={() => close.current()}
      >
        <XIcon aria-hidden="true" className="size-4" />
      </button>
    </Alert>
  );
}

export { Alert, AlertTitle, AlertDescription, SavedAlert };
