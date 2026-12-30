// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './button';

afterEach(cleanup);

const button = () => screen.getByRole<HTMLButtonElement>('button');

describe('Button', () => {
  it('keeps the focus when it turns off under it, does nothing, and is really off once it is left', () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    const form = (disabled: boolean) => (
      <form onSubmit={onSubmit}>
        <Button disabled={disabled} onClick={onClick}>
          Run
        </Button>
      </form>
    );
    const { rerender } = render(form(false));
    button().focus();
    fireEvent.click(button());
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    rerender(form(true));
    expect(document.activeElement).toBe(button());
    expect(button().disabled).toBe(false); // a disabled button loses the focus
    expect(button().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button());
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    // another window: the button is still the page's active element
    fireEvent.blur(button());
    expect(button().getAttribute('aria-disabled')).toBe('true');

    act(() => button().blur());
    expect(button().disabled).toBe(true);
    expect(button().hasAttribute('aria-disabled')).toBe(false);
  });

  it('is off at once when it does not have the focus, and works again when it is on', () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button disabled>Run</Button>);
    expect(button().disabled).toBe(true);
    rerender(<Button onClick={onClick}>Run</Button>);
    button().focus();
    fireEvent.click(button());
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button().hasAttribute('aria-disabled')).toBe(false);
  });

  it('still tells its owner about focus and blur', () => {
    const [onFocus, onBlur] = [vi.fn(), vi.fn()];
    render(
      <Button onFocus={onFocus} onBlur={onBlur}>
        Run
      </Button>,
    );
    fireEvent.focus(button());
    fireEvent.blur(button());
    expect([onFocus, onBlur].map((spy) => spy.mock.calls.length)).toEqual([1, 1]);
  });
});
