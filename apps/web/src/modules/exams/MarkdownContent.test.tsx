// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkdownContent } from './MarkdownContent';

vi.mock('react-markdown', () => ({
  default: ({
    components,
  }: {
    components: Record<
      string,
      (props: { href?: string; title?: string; children?: ReactNode; node?: unknown }) => ReactNode
    >;
  }) =>
    components.a?.({
      href: 'https://example.com',
      title: undefined,
      children: 'Documentation',
      node: {},
    }) ?? null,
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
});
