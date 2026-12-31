// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import i18n from 'i18next';
import { afterEach, beforeEach, expect, it } from 'vitest';
import '@/i18n';
import { TestCase } from './test-case';

afterEach(cleanup);

beforeEach(async () => {
  await i18n.changeLanguage('sl');
});

it.each([
  ['sql', '', '(brez izpisa)'], // no rows
  ['sql', '\n', '(brez izpisa)'], // one row with an empty text
  ['javascript', '', '(brez izpisa)'],
  ['python', '', '(brez izpisa)'],
] as const)('shows the empty output of %s, %j, as %s', (language, output, shown) => {
  const result = { stdout: output, passed: true, timedOut: false, exitCode: 0 };
  const { container } = render(
    <TestCase name="Test 1" input="" expectedOutput={output} result={result} language={language} />,
  );
  const lines = [...container.querySelectorAll('p')].map((line) => line.textContent);
  expect(lines.slice(1)).toEqual([`Dobljen izpis:${shown}`, `Pričakovan izpis:${shown}`]);
  expect(lines[0]).not.toContain('(brez izpisa)'); // an input isn't an output
});
