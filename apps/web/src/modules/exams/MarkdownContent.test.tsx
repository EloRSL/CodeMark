// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkdownContent } from './MarkdownContent';

const parsed = vi.hoisted(() => ({ times: 0 }));
vi.mock('react-markdown', () => ({
  default: ({
    components,
  }: {
    components: Record<
      string,
      (props: { href?: string; title?: string; children?: ReactNode; node?: unknown }) => ReactNode
    >;
  }) => {
    parsed.times++;
    return (
      components.a?.({
        href: 'https://example.com',
        title: undefined,
        children: 'Documentation',
        node: {},
      }) ?? null
    );
  },
}));

afterEach(cleanup);

describe('MarkdownContent', () => {
  it('opens links safely without passing the syntax tree node to the link', async () => {
    const { container } = render(<MarkdownContent source="[Documentation](https://example.com)" />);
    await waitFor(() => expect(container.querySelector('a')).not.toBeNull());
    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://example.com');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.hasAttribute('node')).toBe(false);
  });

  it('parses a text again only when it changes, not on every key in the editor beside it', async () => {
    const { container, rerender } = render(<MarkdownContent source="one" />);
    await waitFor(() => expect(container.querySelector('a')).not.toBeNull());
    const before = parsed.times;
    rerender(<MarkdownContent source="one" />);
    expect(parsed.times).toBe(before);
    rerender(<MarkdownContent source="two" />);
    expect(parsed.times).toBe(before + 1);
  });
});
