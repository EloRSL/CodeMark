import { lazy, memo, Suspense } from 'react';

const ReactMarkdown = lazy(() => import('react-markdown'));

/** Memoized: on the student's page every key in the editor renders every task again. */
export const MarkdownContent = memo(function MarkdownContent({ source }: { source: string }) {
  if (!source) return null;

  return (
    <div className="space-y-3 break-words [&_a]:text-primary [&_a]:underline [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:text-sm [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-background [&_pre]:p-3 [&_pre]:text-sm [&_code]:font-mono [&_code]:text-sm [&_ul]:list-disc [&_ul]:pl-5">
      <Suspense fallback={<p className="whitespace-pre-wrap">{source}</p>}>
        <ReactMarkdown
          components={{
            a: ({ href, title, children }) => (
              <a href={href} title={title} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            ),
          }}
        >
          {source}
        </ReactMarkdown>
      </Suspense>
    </div>
  );
});
