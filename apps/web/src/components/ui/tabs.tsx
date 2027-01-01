import * as React from 'react';
import { cn } from 'cn';
import { Tabs as TabsPrimitive } from 'radix-ui';

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn('flex flex-col gap-4', className)}
      {...props}
    />
  );
}

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      // no overflow-x-auto: the active line hangs 1 px below, and a scrolling list shows a scrollbar for it
      className={cn('flex items-center gap-6 border-b', className)}
      {...props}
    />
  );
}

/** 14 px; the active tab is 600 with a 2 px `primary` line on the bottom border (DESIGN.md section 5). */
function TabsTrigger({
  className,
  onMouseDown,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex items-center gap-2 px-0.5 py-2.5 text-sm whitespace-nowrap text-muted-foreground outline-none after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-primary after:opacity-0 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:text-disabled-foreground data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:after:opacity-100 max-sm:min-h-11 [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      // Radix focuses the tab from script on mousedown, which Chrome can show as keyboard focus
      onMouseDown={(event) => {
        event.currentTarget.focus({ focusVisible: false } as FocusOptions);
        onMouseDown?.(event);
      }}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      // Radix makes it a stop for the Tab key, so it shows its focus like everything else
      className={cn(
        'flex-1 rounded-sm text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
