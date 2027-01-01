// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PYTHON_COLOURS } from './pythonColours';
import { testValue } from './testValue';

const { string, number, keyword } = PYTHON_COLOURS;

afterEach(() => cleanup());

/** The shown text, and the colour of each coloured part. */
function shown(...args: Parameters<typeof testValue>) {
  const { container } = render(<div>{testValue(...args)}</div>);
  const parts = [...container.querySelectorAll<HTMLElement>('span[style]')].map((span) => {
    const probe = document.createElement('span');
    return [
      span.textContent,
      Object.values(PYTHON_COLOURS).find((color) => {
        probe.style.color = color;
        return probe.style.color === span.style.color;
      }),
    ];
  });
  return { text: container.textContent, parts };
}

describe('testValue', () => {
  it.each([
    ['python', 'Ana\n', '"Ana"', string],
    ['python', '-45\n', '-45', number],
    ['python', 'True', 'True', number],
    ['python', 'true', '"true"', string],
    ['javascript', 'Ana', '"Ana"', string],
    ['javascript', 'false', 'false', number],
    ['javascript', 'undefined', 'undefined', number],
    ['javascript', 'null', 'null', number],
    ['javascript', 'NaN', 'NaN', number],
    ['javascript', '-Infinity', '-Infinity', number],
    ['javascript', '[oops', '"[oops"', string],
  ] as const)('%s shows %j as %s', (language, value, text, color) => {
    expect(shown(value, language, false)).toEqual({ text, parts: [[text, color]] });
  });

  it('colours the strings and numbers inside an array of JavaScript', () => {
    expect(shown('["a",1]', 'javascript', false)).toEqual({
      text: '["a",1]',
      parts: [
        ['"a"', string],
        ['1', number],
      ],
    });
  });

  it('colours an object of JavaScript too', () => {
    expect(shown('{"a":1}', 'javascript', false)).toEqual({
      text: '{"a":1}',
      parts: [
        ['"a"', string],
        ['1', number],
      ],
    });
  });

  it('shows SQL rows cell by cell, text quoted as SQL does', () => {
    expect(shown("O'Hara|5\nNULL|2.5\n", 'sql', false)).toEqual({
      text: "'O''Hara'|5\nNULL|2.5",
      parts: [
        ["'O''Hara'", string],
        ['5', number],
        ['NULL', number],
        ['2.5', number],
      ],
    });
  });

  it("colours an SQL test's tables as SQL", () => {
    const value = "CREATE TABLE t(a, b);\nINSERT INTO t VALUES ('Ana', 3);";
    const { text, parts } = shown(value, 'sql', true);
    expect(text).toBe(value);
    expect(parts).toEqual(
      expect.arrayContaining([
        ['INSERT', keyword],
        ["'Ana'", string],
        ['3', number],
      ]),
    );
  });
});
