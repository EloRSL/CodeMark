import { MarkdownContent } from './MarkdownContent';

/** A line of the instructions that the design shows as its own box (#194). */
const EXAMPLE = /^(Primer|Example):\s*(\S.*)$/;

/** The instructions, split at their example lines; a line inside a code block stays in it. */
function partsOf(source: string) {
  const parts: (string | { label: string; code: string })[] = [];
  let text: string[] = [];
  let fence: string | undefined;
  for (const line of source.split(/\r?\n/)) {
    const [, marker, rest = ''] = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    // a block ends at its own mark, at least as long and with nothing after it
    if (marker && !fence) fence = marker;
    else if (marker && fence && marker.startsWith(fence) && !rest.trim()) fence = undefined;
    const [, label, code] = (!fence && EXAMPLE.exec(line)) || [];
    if (label && code) {
      // the box is all code, so the marks of inline code would only show as text
      parts.push(text.join('\n'), { label, code: code.replaceAll('`', '') });
      text = [];
    } else text.push(line);
  }
  return [...parts, text.join('\n')];
}

/** A task's instructions: Markdown, with each "Primer:" or "Example:" line as the box of A3. */
export function Instructions({ source }: { source: string }) {
  return (
    <div className="space-y-3.5">
      {partsOf(source).map((part, index) =>
        typeof part === 'string' ? (
          <MarkdownContent key={index} source={part.trim() && part} />
        ) : (
          <div key={index} className="flex flex-col gap-1 rounded-lg bg-background p-3">
            <p className="text-xs text-muted-foreground">{part.label}</p>
            <p className="font-mono text-[13px] break-words whitespace-pre-wrap">{part.code}</p>
          </div>
        ),
      )}
    </div>
  );
}
