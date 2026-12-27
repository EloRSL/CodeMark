// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { NumberInput } from './number-input';

afterEach(cleanup);

let value: number;
/** A page that keeps the number, as the exam editor does. */
function Page({ start, format }: { start: number; format?: (value: number) => string }) {
  const [number, setNumber] = useState(start);
  value = number;
  return (
    <>
      <NumberInput aria-label="Points" value={number} onChange={setNumber} format={format} />
      <button onClick={() => setNumber(7)}>Reload</button>
    </>
  );
}
const field = () => screen.getByLabelText<HTMLInputElement>('Points');
/** What the browser reports after each key; "2." is an empty value until the next digit. */
const type = (...values: string[]) =>
  values.forEach((typed) => fireEvent.change(field(), { target: { value: typed } }));

it('keeps the field as typed while "2.5" is half typed', () => {
  render(<Page start={1} />);
  type('2', '');
  expect(field().value).toBe(''); // a 0 written here would make the next key "05"
  type('2.5');
  expect([field().value, value]).toEqual(['2.5', 2.5]);
});

it('formats the number only before and after typing', () => {
  render(<Page start={2} format={(n) => n.toFixed(3)} />);
  expect(field().value).toBe('2.000');
  type('3');
  expect(field().value).toBe('3');
  type('', '3.5');
  expect([field().value, value]).toEqual(['3.5', 3.5]);
  fireEvent.blur(field());
  expect(field().value).toBe('3.500');
});

it('shows the stored number once an empty field is left', () => {
  render(<Page start={1} />);
  type('');
  fireEvent.blur(field());
  expect([field().value, value]).toEqual(['0', 0]);
});

it('drops the focus on a wheel, which would change the number', () => {
  render(<Page start={2} />);
  field().focus();
  fireEvent.wheel(field());
  expect(document.activeElement).toBe(document.body);
});

it('shows a number that changed somewhere else', () => {
  render(<Page start={1} />);
  type('2');
  fireEvent.click(screen.getByText('Reload'));
  expect(field().value).toBe('7');
});
