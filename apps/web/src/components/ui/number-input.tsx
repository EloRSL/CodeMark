import { useState, type ComponentProps } from 'react';
import { Input } from './input';

/**
 * A number field that keeps what was typed. A page that only stores the number would rewrite the
 * field on every key: the browser reports "2." as empty, that became 0, and "2.5" was saved as 5.
 */
export function NumberInput({
  value,
  onChange,
  format = String,
  ...props
}: Omit<ComponentProps<typeof Input>, 'type' | 'value' | 'onChange' | 'onBlur'> & {
  value: number;
  /** An empty or half-typed number is 0. */
  onChange: (value: number) => void;
  /** How the number looks while nobody types in it. */
  format?: (value: number) => string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Input
      type="number"
      // a number that changed somewhere else replaces what was typed
      value={typed !== null && Number(typed) === value ? typed : format(value)}
      onChange={(event) => {
        setTyped(event.target.value);
        onChange(Number(event.target.value));
      }}
      onBlur={() => setTyped(null)}
      // a wheel over the focused field would change the number, and the page would save it
      onWheel={(event) => event.currentTarget.blur()}
      {...props}
    />
  );
}
