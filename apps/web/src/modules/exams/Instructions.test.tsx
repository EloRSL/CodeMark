// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Instructions } from './Instructions';

vi.mock('react-markdown', () => ({
  default: ({ children }: { children: string }) => <p data-markdown="">{children}</p>,
}));

afterEach(cleanup);

const texts = (container: HTMLElement) =>
  [...container.querySelectorAll('p')].map((p) => p.textContent);

describe('Instructions', () => {
  it('shows a "Primer:" or "Example:" line as a box, also right after the text', async () => {
    const source = 'Write it.\nPrimer: f(1) vrne True.\nMore.\n\nExample: f(2)';
    const { container } = render(<Instructions source={source} />);
    await waitFor(() => expect(container.querySelectorAll('[data-markdown]')).toHaveLength(4));
    expect(texts(container)).toEqual([
      'Write it.',
      'Primer',
      'f(1) vrne True.',
      'More.\n',
      'Example',
      'f(2)',
    ]);
  });

  it('reads the inside of the box as Markdown', async () => {
    const { container } = render(<Instructions source="Example: `f(1)` returns `True`" />);
    await waitFor(() => expect(texts(container)).toEqual(['Example', '`f(1)` returns `True`']));
  });

  it('leaves such a line inside a code block as it is', async () => {
    const source = '````\n```\nExample: not a box\n```\n````';
    const { container } = render(<Instructions source={source} />);
    await waitFor(() => expect(texts(container)).toEqual([source]));
  });
});
