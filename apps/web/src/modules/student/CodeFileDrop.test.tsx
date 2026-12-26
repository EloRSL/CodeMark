// @vitest-environment jsdom
import { LIMITS } from '@codemark/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import i18n from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { CodeFileDrop } from './CodeFileDrop';

beforeEach(async () => {
  await i18n.changeLanguage('en');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// jsdom's File can't be read, so the test gives it its text
function file(name: string, text: string) {
  return Object.assign(new File([], name), { text: () => Promise.resolve(text) });
}

function setup(code: string) {
  const onCode = vi.fn();
  const view = render(
    <CodeFileDrop code={code} onCode={onCode} header={<h3>Code</h3>}>
      <p>editor</p>
    </CodeFileDrop>,
  );
  const choose = (chosen: File) =>
    fireEvent.change(view.container.querySelector('input')!, { target: { files: [chosen] } });
  const drop = (dropped: File) =>
    fireEvent.drop(screen.getByText('editor'), {
      dataTransfer: { types: ['Files'], files: [dropped] },
    });
  return { onCode, choose, drop };
}

describe('CodeFileDrop (S13)', () => {
  it('puts a file into an empty editor without asking', async () => {
    const { onCode, choose } = setup('');
    choose(file('solution.txt', 'print(1)'));
    await waitFor(() => expect(onCode).toHaveBeenCalledWith('print(1)'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['Replace code', 1],
    ['Cancel', 0],
  ])('asks before replacing code; answer %s', async (answer, calls) => {
    const { onCode, drop } = setup('print(0)');
    drop(file('solution.TXT', 'print(1)'));
    const dialog = await screen.findByRole('dialog', { name: 'Replace the code?' });
    expect(dialog.textContent).toContain('solution.TXT');
    expect(onCode).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: answer }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onCode).toHaveBeenCalledTimes(calls);
  });

  it('refuses a file that is not .txt, and one that is too big', async () => {
    const { onCode, choose } = setup('');
    choose(file('solution.py', 'print(1)'));
    expect(screen.getByRole('alert').textContent).toContain('Only a .txt file');
    const big = new File(['x'.repeat(LIMITS.codeBytes + 1)], 'big.txt');
    choose(big);
    expect(screen.getByRole('alert').textContent).toContain('too big');
    expect(onCode).not.toHaveBeenCalled();
  });

  it('says that a file could not be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { choose } = setup('');
    const broken = Object.assign(new File([], 'broken.txt'), {
      text: () => Promise.reject(new Error('gone')),
    });
    choose(broken);
    expect(await screen.findByText("The file couldn't be read.")).toBeTruthy();
  });

  it('refuses a file that is not UTF-8 text, and keeps the code', async () => {
    const { onCode, choose } = setup('print(1)');
    choose(file('a.txt', 'p\0r\0i\0n\0t\0'));
    expect(await screen.findByText(/isn't plain text in UTF-8/)).toBeTruthy();
    choose(file('b.txt', '\uFFFD\uFFFDcode'));
    await waitFor(() => expect(screen.getByText(/isn't plain text in UTF-8/)).toBeTruthy());
    expect(onCode).not.toHaveBeenCalled();
  });

  it('gives the editor Windows line endings as \\n, as it shows them', async () => {
    const { onCode, choose } = setup('');
    choose(file('a.txt', 'print(1)\r\nprint(2)\r'));
    await waitFor(() => expect(onCode).toHaveBeenCalledWith('print(1)\nprint(2)\n'));
  });

  it('keeps a file dropped next to the editor from opening in place of the page', () => {
    setup('');
    const dropped = new Event('drop', { cancelable: true });
    Object.assign(dropped, { dataTransfer: { types: ['Files'] } });
    window.dispatchEvent(dropped);
    expect(dropped.defaultPrevented).toBe(true);

    const text = new Event('drop', { cancelable: true });
    Object.assign(text, { dataTransfer: { types: ['text/plain'] } });
    window.dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);
  });
});
