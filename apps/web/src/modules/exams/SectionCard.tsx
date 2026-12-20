import { useId, type ReactNode } from 'react';

/** One card of the exam editor: a numbered title and its fields (DESIGN.md section 5; R7). */
export function SectionCard({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-xl border bg-card p-6 max-sm:p-4"
    >
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-content-center rounded-full bg-primary text-sm font-bold text-primary-foreground"
        >
          {number}
        </span>
        <h2 id={titleId} className="text-lg font-bold">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}
