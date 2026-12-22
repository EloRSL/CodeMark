import { CodeIcon } from '@phosphor-icons/react/dist/csr/Code';
import { ListBulletsIcon } from '@phosphor-icons/react/dist/csr/ListBullets';
import { TextBIcon } from '@phosphor-icons/react/dist/csr/TextB';
import { TextItalicIcon } from '@phosphor-icons/react/dist/csr/TextItalic';
import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { RequiredLabel } from './formParts';

/** What each toolbar button puts around the selected text (or around the cursor). */
const FORMATS = {
  bold: { Icon: TextBIcon, before: '**', after: '**' },
  italic: { Icon: TextItalicIcon, before: '*', after: '*' },
  code: { Icon: CodeIcon, before: '`', after: '`' },
  list: { Icon: ListBulletsIcon, before: '- ', after: '' },
} as const;

/** `value` with the format applied to `from`..`to`, and where the selection goes afterwards. */
export function formatMarkdown(
  value: string,
  from: number,
  to: number,
  kind: keyof typeof FORMATS,
) {
  const { before, after } = FORMATS[kind];
  if (kind === 'list') {
    // from the start of the first line: a "- " in the middle of a line makes no list
    const start = value.slice(0, from).lastIndexOf('\n') + 1;
    const marked = value.slice(start, to).replace(/^/gm, before);
    const end = start + marked.length;
    // the chosen lines stay selected, and with nothing chosen the cursor stays where it was
    return {
      value: `${value.slice(0, start)}${marked}${value.slice(to)}`,
      start: from === to ? end : start,
      end,
    };
  }
  // The marks go inside the outer spaces: "**two **" isn't bold.
  const chosen = value.slice(from, to);
  const text = chosen.trim();
  const start = from + chosen.length - chosen.trimStart().length;
  return {
    value: `${value.slice(0, start)}${before}${text}${after}${value.slice(start + text.length)}`,
    start: start + before.length,
    end: start + before.length + text.length,
  };
}

/** A text area with the toolbar of the design: Markdown around the selection (A2-urejanje). */
export function MarkdownField({
  label,
  required = false,
  value,
  onChange,
  maxLength,
  error,
  minHeight,
}: {
  label: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  error: string | null;
  minHeight: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const errorId = `${id}-error`;
  const area = useRef<HTMLTextAreaElement>(null);

  const format = (kind: keyof typeof FORMATS) => {
    const element = area.current;
    if (!element) return;
    const result = formatMarkdown(value, element.selectionStart, element.selectionEnd, kind);
    onChange(result.value);
    // the new value is in the DOM only after the render
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(result.start, result.end);
    });
  };

  return (
    <Field data-invalid={error !== null}>
      {required ? (
        <RequiredLabel htmlFor={id}>{label}</RequiredLabel>
      ) : (
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
      )}
      <div className="overflow-hidden rounded-lg border border-input bg-card focus-within:border-ring focus-within:ring-2 focus-within:ring-ring group-data-[invalid=true]/field:border-destructive">
        <div
          role="toolbar"
          aria-label={`${label}: ${t('exams.markdown.toolbar')}`}
          className="flex flex-wrap gap-x-4 gap-y-1 border-b bg-background px-3 py-[9px]"
        >
          {(Object.keys(FORMATS) as (keyof typeof FORMATS)[]).map((kind) => {
            const { Icon } = FORMATS[kind];
            return (
              <button
                key={kind}
                type="button"
                className="flex items-center gap-1.5 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11"
                onClick={() => format(kind)}
              >
                <Icon aria-hidden="true" className="size-4" />
                {t(`exams.markdown.${kind}`)}
              </button>
            );
          })}
        </div>
        <Textarea
          ref={area}
          id={id}
          required={required}
          maxLength={maxLength}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          style={{ minHeight }}
          className="max-h-64 resize-y rounded-none border-0 focus-visible:ring-0"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </Field>
  );
}
