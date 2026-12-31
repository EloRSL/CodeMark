// @vitest-environment jsdom
import { completionStatus, startCompletion } from '@codemirror/autocomplete';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { forceParsing, indentUnit } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Language } from '@codemark/contracts';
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
  it('names the editor for a screen reader, and renames it when the label changes', () => {
    const { container, rerender } = render(
      <CodeEditor value="x = 1" autocomplete={false} label="Začetna koda" />,
    );
    const content = () => container.querySelector('.cm-content')!;
    expect(content().getAttribute('aria-label')).toBe('Začetna koda');
    rerender(<CodeEditor value="x = 1" autocomplete={false} label="Starter code" />);
    expect(content().getAttribute('aria-label')).toBe('Starter code');
  });

  it('colours the language it is given, also when that changes', async () => {
    const { container, rerender } = render(
      <CodeEditor value="SELECT 1" autocomplete={false} language="sql" />,
    );
    // CodeMirror colours for 20 ms at once and the rest a moment later, so a busy computer needs a wait
    const coloured = (text: string) =>
      waitFor(() => expect(container.querySelector('.cm-line span')?.textContent).toBe(text));
    await coloured('SELECT');
    rerender(<CodeEditor value="SELECT 1" autocomplete={false} />);
    await coloured('1'); // in Python only the number has a colour
    rerender(<CodeEditor value="const n = 1" autocomplete={false} language="javascript" />);
    await coloured('const');
  });

  it('lets the keyboard reach code that is only to read, so a long line can be scrolled', () => {
    const { container, rerender } = render(
      <CodeEditor value="x = 1" autocomplete={false} label="Code" readOnly />,
    );
    const content = () => container.querySelector('.cm-content')!;
    const attributes = () =>
      ['tabindex', 'aria-readonly', 'aria-label'].map((name) => content().getAttribute(name));
    expect(attributes()).toEqual(['0', 'true', 'Code']);
    rerender(<CodeEditor value="x = 1" autocomplete={false} label="Code" />);
    expect(attributes()).toEqual([null, null, 'Code']);
  });

  it('drops the minimum height with fitContent, for a short read-only code', () => {
    const { container } = render(<CodeEditor value="x = 1" autocomplete={false} fitContent />);
    expect(container.firstElementChild!.className).toContain('min-h-0!');
  });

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

  it.each<[string, string, string, Language?]>([
    ['four spaces, as Python code usually is', 'def f(n):\n    total = 0', '    '],
    ['four spaces in a new block', 'x = 1\ndef f(n):', '    '],
    ['two spaces in code that has two', 'def f(n):\n  total = 0', '  '],
    ['two spaces after a comment and an empty line', 'if a:  # why\n\n  b()', '  '],
    ['a tab in code that has tabs', 'def f(n):\n\ttotal = 0', '\t'],
    [
      'four below a docstring with an example',
      '"""Example:\n  f(2)\n"""\ndef f(n):\n    x = 1',
      '    ',
    ],
    ['four below a dictionary', 'd = {"a":\n  1}\ndef f(n):\n    x = 1', '    '],
    ['four below a comment further in', 'def f(n):\n        # why\n    x = 1', '    '],
    ['two in a block that has only a comment yet', 'def f(n):\n  # your code', '  '],
    ['two inside a method of a class', 'class A:\n  def f(self):\n    x = 1', '    '],
    ['two in JavaScript without a block yet', 'function f(n) {', '  ', 'javascript'],
    ['four in JavaScript that has four', 'function f(n) {\n    let x = 0;', '    ', 'javascript'],
    [
      'four in a new JavaScript block',
      'function f() {\n    g();\n}\nif (a) {',
      '    ',
      'javascript',
    ],
    ['a tab in JavaScript that has tabs', 'function f(n) {\n\tlet x = 0;', '\t', 'javascript'],
    ['four after a JavaScript comment', 'if (a) { // why\n\n    b();', '    ', 'javascript'],
    [
      'four below a JavaScript comment with an example',
      '/**\n * f({\n *   a: 1,\n * })\n */\nfunction f(o) {\n    g();',
      '    ',
      'javascript',
    ],
    [
      'four below a JavaScript comment further in',
      'if (a) {\n        // why\n    b();',
      '    ',
      'javascript',
    ],
    [
      'four below a long JavaScript comment that is less far in',
      'if (a) {\n/* why\n *\n * it is\n */\n    b();',
      '    ',
      'javascript',
    ],
    [
      'two in JavaScript whose parameters are further in',
      'function f(\n    a,\n) {\n  g();',
      '  ',
      'javascript',
    ],
    [
      'four below a JavaScript object that starts on the line of its bracket',
      'const p = { x: 1,\n            y: 2 };\nif (a) {\n    g();',
      '    ',
      'javascript',
    ],
    [
      'four in JavaScript with a comment before the code',
      'function f() {\n    /* x */ if (a) {\n        g();',
      '        ',
      'javascript',
    ],
    [
      'four below a JavaScript comment without stars',
      '/*\nf({\n  a: 1\n})\n*/\nfunction f(o) {\n    g();',
      '    ',
      'javascript',
    ],
    [
      'four below a JavaScript text of several lines',
      'g("x");\nconst a = `\nf({\n  \\`a: 1\n})`;\nif (a) {\n    g();',
      '    ',
      'javascript',
    ],
    [
      'four below JavaScript texts that look like comments',
      `const a = ["/*", '/*', "\\"/*", '\\'/*']; // /* \`\nif (a) {\n    g();`,
      '    ',
      'javascript',
    ],
    [
      'two in a JavaScript block that has only a long comment at its start',
      'function f() {\n/*\n * todo\n */',
      '  ',
      'javascript',
    ],
    [
      'four in a JavaScript block that has only a /* */ comment yet',
      'function f(n) {\n    /* your code */',
      '    ',
      'javascript',
    ],
    [
      'two in JavaScript with a template inside a template',
      "const a = `${b.map((x) => `\n  it's {\n      c\n  }`)}`;\nfunction f() {\n  g();",
      '  ',
      'javascript',
    ],
    [
      'two in JavaScript with a backtick in a regular expression',
      'const r = /`/;\nconst t = `\nul {\n    c\n}`;\nfunction f() {\n  g();',
      '  ',
      'javascript',
    ],
    [
      'two in JavaScript with a bracket at the end of a comment',
      'const a = b // {\n    + c;\nfunction f() {\n  g();',
      '  ',
      'javascript',
    ],
    [
      'two below an empty JavaScript block that ends further in',
      'f(function () {\n    });\nfunction g() {\n  b();',
      '  ',
      'javascript',
    ],
    [
      'two below a JavaScript object that is further in',
      'f({\n      a: 1,\n    });\nfunction g() {\n  b();',
      '  ',
      'javascript',
    ],
    [
      'two in a JavaScript class below such an object',
      'f({\n      a: 1,\n});\nclass A {\n  b = 1;',
      '  ',
      'javascript',
    ],
    [
      'two in a JavaScript switch below such an object',
      'f({\n      a: 1,\n});\nswitch (a) {\n  case 1:',
      '    ',
      'javascript',
    ],
    [
      'four in a JavaScript object without any block',
      'const a = {\n    b: 1,',
      '    ',
      'javascript',
    ],
    [
      'two below a JavaScript block that is very far in',
      'if (a) {\n         b();\n}\nif (c) {\n  d();',
      '  ',
      'javascript',
    ],
    [
      'four below a JavaScript block of tabs and spaces',
      '\tif (a) {\n    b();\n\t}\nif (c) {\n    d();',
      '    ',
      'javascript',
    ],
    ['two tabs in JavaScript that starts a tab in', '\tif (a) {\n\t\tb();', '\t\t', 'javascript'],
    [
      'four in a JavaScript block that has only a comment yet',
      'function f(n) {\n    // your\n      // code',
      '    ',
      'javascript',
    ],
    [
      'four inside a JavaScript generator',
      'class A {\n    * f() {\n        g();',
      '        ',
      'javascript',
    ],
  ])('indents by %s', (_, code, indent, language) => {
    const { container } = render(
      <CodeEditor value={code} autocomplete={false} language={language} />,
    );
    const view = getEditor(container);
    const enter = () =>
      runScopeHandlers(view, new KeyboardEvent('keydown', { key: 'Enter' }), 'editor');
    act(() => view.dispatch({ selection: { anchor: view.state.doc.length } }));
    act(() => void enter());
    expect(view.state.doc.toString()).toBe(`${code}\n${indent}`);
  });

  it('indents long JavaScript by its own step once CodeMirror has read all of it', () => {
    const code = `${'x = [1, 2];\n'.repeat(8_000)}if (a) {\n    b();`;
    const { container } = render(
      <CodeEditor value={code} autocomplete={false} language="javascript" />,
    );
    const view = getEditor(container);
    act(() => void forceParsing(view, code.length, 10_000)); // it goes on in the background
    expect(view.state.facet(indentUnit)).toBe('    ');
  });

  it.each<[string, string, Language?]>([
    ['many empty lines', `"""\nif 0${':#'.repeat(25_600)}\n${'\n'.repeat(51_000)}"""\n`],
    // line breaks for a regular expression, but not for Python
    ['U+2028', `if 0${':#'.repeat(51_000)}\u2028`],
    ['U+2029', `if 0${':#'.repeat(51_000)}\u2029`],
    ['JavaScript that takes long to parse', '(a='.repeat(34_000), 'javascript'],
  ])('opens code made to slow it down at once: %s', (_, code, language) => {
    // a student could send this: the professor's review screen stood still for 9 seconds
    const start = performance.now();
    render(<CodeEditor value={code} autocomplete={false} readOnly language={language} />);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('reads the blocks of a very long JavaScript line at once', () => {
    // side by side: the parser itself can run out of stack on thousands of nested ones
    const code = ' '.repeat(100_000) + '{a}'.repeat(17_000);
    const { container } = render(
      <CodeEditor value={code} autocomplete={false} readOnly language="javascript" />,
    );
    const start = performance.now();
    expect(forceParsing(getEditor(container), code.length, 10_000)).toBe(true);
    expect(performance.now() - start).toBeLessThan(2000);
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

  it('highlights the first and the last line in any order, and follows a new list', () => {
    const editor = (lines: number[]) => (
      <CodeEditor value={'x = 1\nx = 2\nprint(x)'} autocomplete={false} highlightLines={lines} />
    );
    const { container, rerender } = render(editor([3, 1]));
    const highlighted = () =>
      [...container.querySelectorAll('.cm-highlighted-code-line')].map((line) => line.textContent);
    expect(highlighted()).toEqual(['x = 1', 'print(x)']);
    rerender(editor([2]));
    expect(highlighted()).toEqual(['x = 2']);
  });

  it('undoes what was typed, but never brings back the code of another task', () => {
    const { container, rerender } = render(<CodeEditor value="first task" autocomplete={false} />);
    rerender(<CodeEditor value="second task" autocomplete={false} />);
    const view = getEditor(container);
    act(() => view.dispatch({ changes: { from: 0, insert: '# ' } }));
    const undo = () => fireEvent.keyDown(view.contentDOM, { key: 'z', ctrlKey: true });
    undo();
    expect(view.state.doc.toString()).toBe('second task');
    undo();
    expect(view.state.doc.toString()).toBe('second task');
  });

  it('is destroyed with its component, listeners included', () => {
    const { container, unmount } = render(<CodeEditor value="x = 1" autocomplete={false} />);
    const destroy = vi.spyOn(getEditor(container), 'destroy');
    unmount();
    expect(destroy).toHaveBeenCalledOnce();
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

// jsdom reads the colours CodeMirror injects as style rules, so a token's computed style is its colour.
describe('CodeEditor look', () => {
  const colourOf = (container: HTMLElement, text: string) => {
    const token = [...container.querySelectorAll<HTMLElement>('.cm-line span')].find(
      (span) => span.textContent === text,
    );
    if (!token) throw new Error(`No token ${text}`);
    return getComputedStyle(token).color;
  };

  it('colours Python as DESIGN.md section 2 says', () => {
    const { container } = render(
      <CodeEditor
        value={'# note\nif x:\n    print("a", 7, True)\nn = input().split()'}
        autocomplete={false}
      />,
    );

    expect(colourOf(container, '# note')).toBe('rgb(85, 101, 93)');
    expect(colourOf(container, 'if')).toBe('rgb(122, 62, 157)');
    expect(colourOf(container, '"a"')).toBe('rgb(23, 102, 63)');
    expect(colourOf(container, '7')).toBe('rgb(138, 75, 0)');
    expect(colourOf(container, 'True')).toBe('rgb(138, 75, 0)');
    expect(colourOf(container, 'print')).toBe('rgb(29, 95, 167)');
    expect(colourOf(container, 'split')).toBe('rgb(29, 95, 167)'); // a method call too
  });

  // The base theme also sets these, and which rule wins differs in jsdom; ours must be among the rules.
  const injected = (selector: string, property: 'fontFamily' | 'fontSize' | 'backgroundColor') =>
    [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .filter((rule): rule is CSSStyleRule => 'selectorText' in rule)
      .filter((rule) => rule.selectorText.endsWith(selector))
      .map((rule) => rule.style[property]);

  it('uses the page code font at 13 px, and the warning colour for highlighted lines', () => {
    const { container } = render(<CodeEditor value={'x = 1'} autocomplete={false} />);

    // `inherit` takes the font of the wrapper, so the wrapper must have the code font
    expect(container.firstElementChild!.classList).toContain('font-mono');
    expect(injected('.cm-scroller', 'fontFamily')).toContain('inherit');
    expect(injected('.cm-scroller', 'fontSize')).toContain('13px');
    expect(injected('.cm-highlighted-code-line', 'backgroundColor')).toContain('var(--warning-bg)');
  });
});
