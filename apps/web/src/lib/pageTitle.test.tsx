// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import '@/i18n';
import { usePageTitle } from './pageTitle';

afterEach(cleanup);

function Page({ parts }: { parts: (string | false | undefined)[] }) {
  usePageTitle(...parts);
  return null;
}

it('names the page before the app, without the parts that are missing, and takes its name along', () => {
  const page = render(<Page parts={[false, undefined]} />);
  expect(document.title).toBe('CodeMark');
  page.rerender(<Page parts={['Students', 'Exam 1']} />);
  expect(document.title).toBe('Students · Exam 1 · CodeMark');
  page.unmount();
  expect(document.title).toBe('CodeMark');
});
