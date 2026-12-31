import { useId, type ReactNode } from 'react';

/** One section of the exam editor: a title and its fields (DESIGN.md section 5; R7). */
export function SectionCard({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-4 border-t pt-5 first:border-t-0 first:pt-0"
    >
      <h2 id={titleId} className="text-base font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}
