// @vitest-environment jsdom
import { completionStatus, startCompletion } from '@codemirror/autocomplete';
import { act, cleanup, render } from '@testing-library/react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodeEditor } from './CodeEditor';

afterEach(cleanup);

function getEditor(container: HTMLElement): EditorView {
  const element = container.querySelector<HTMLElement>('.cm-editor');

  if (!element) {
    throw new Error('Code editor is missing');
  }

  const view = EditorView.findFromDOM(element);

  if (!view) {
    throw new Error('Editor view is missing');
  }

  return view;
}

describe('CodeEditor', () => {
  it('displays Python code and line numbers', () => {
    const { container } = render(
      <CodeEditor value={'print("Hello")\nprint("World")'} autocomplete={true} />,
    );

    const view = getEditor(container);

    expect(view.state.doc.toString()).toBe('print("Hello")\nprint("World")');

    expect(container.querySelector('.cm-lineNumbers')).not.toBeNull();
  });

  it('notifies the parent when code changes', () => {
    const onChange = vi.fn();

    const { container } = render(<CodeEditor value="" onChange={onChange} autocomplete={true} />);

    const view = getEditor(container);

    act(() => {
      view.dispatch({
        changes: {
          from: 0,
          insert: 'print("Hello")',
        },
      });
    });

    expect(onChange).toHaveBeenCalledWith('print("Hello")');
  });

  it('updates external code without calling onChange', () => {
    const onChange = vi.fn();

    const { container, rerender } = render(
      <CodeEditor value="x = 1" onChange={onChange} autocomplete={false} />,
    );

    rerender(<CodeEditor value={'x = 2\rprint(x)'} onChange={onChange} autocomplete={false} />);

    expect(getEditor(container).state.doc.toString()).toBe('x = 2\nprint(x)');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('supports read-only mode', () => {
    const { container, rerender } = render(
      <CodeEditor value="print(42)" readOnly={true} autocomplete={false} />,
    );

    const view = getEditor(container);

    expect(view.state.facet(EditorState.readOnly)).toBe(true);
    expect(view.state.facet(EditorView.editable)).toBe(false);

    rerender(<CodeEditor value="print(42)" readOnly={false} autocomplete={false} />);

    expect(view.state.facet(EditorState.readOnly)).toBe(false);
    expect(view.state.facet(EditorView.editable)).toBe(true);
  });

  it('highlights selected lines', () => {
    const { container } = render(
      <CodeEditor
        value={'x = 1\nx = 2\nprint(x)'}
        autocomplete={false}
        readOnly={true}
        highlightLines={[0, 2.5, 99, 2, 2]}
      />,
    );

    const highlighted = container.querySelectorAll('.cm-highlighted-code-line');

    expect(highlighted).toHaveLength(1);
    expect(highlighted[0]?.textContent).toBe('x = 2');
  });
});

it('respects the autocomplete setting', () => {
  const { container, rerender } = render(<CodeEditor value="pri" autocomplete={false} />);

  const view = getEditor(container);

  act(() => {
    view.dispatch({
      selection: { anchor: 3 },
    });

    startCompletion(view);
  });

  expect(completionStatus(view.state)).toBeNull();

  rerender(<CodeEditor value="pri" autocomplete={true} />);

  act(() => {
    startCompletion(view);
  });

  expect(completionStatus(view.state)).not.toBeNull();
});

it('uses the latest onChange callback after rerender', () => {
  const firstOnChange = vi.fn();
  const secondOnChange = vi.fn();

  const { container, rerender } = render(
    <CodeEditor value="" onChange={firstOnChange} autocomplete={false} />,
  );

  rerender(<CodeEditor value="" onChange={secondOnChange} autocomplete={false} />);

  const view = getEditor(container);

  act(() => {
    view.dispatch({
      changes: {
        from: 0,
        insert: 'print(42)',
      },
    });
  });

  expect(firstOnChange).not.toHaveBeenCalled();
  expect(secondOnChange).toHaveBeenCalledWith('print(42)');
});

it.each(['\r', '\r\n'])(
  'does not replace the document when the value is unchanged (%j)',
  (lineBreak) => {
    const { container, rerender } = render(
      <CodeEditor value={'x = 1\nprint(x)'} autocomplete={false} />,
    );

    const view = getEditor(container);
    const dispatch = vi.spyOn(view, 'dispatch');

    rerender(<CodeEditor value={`x = 1${lineBreak}print(x)`} autocomplete={false} />);

    expect(dispatch).not.toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe('x = 1\nprint(x)');
  },
);
