import { describe, expect, it } from 'vitest';
import { formatMarkdown } from './MarkdownField';

describe('formatMarkdown', () => {
  it('wraps the selection, and puts the cursor between the marks when nothing is selected', () => {
    expect(formatMarkdown('a word here', 2, 6, 'bold')).toEqual({
      value: 'a **word** here',
      start: 4,
      end: 8,
    });
    expect(formatMarkdown('ab', 1, 1, 'code')).toEqual({ value: 'a``b', start: 2, end: 2 });
  });

  it('marks the start of every selected line with a list', () => {
    expect(formatMarkdown('x\none\ntwo', 2, 9, 'list')).toEqual({
      value: 'x\n- one\n- two',
      start: 2,
      end: 13,
    });
  });

  it('leaves the cursor after the bullet when no line is selected, so typing keeps it', () => {
    expect(formatMarkdown('ab', 1, 1, 'list')).toEqual({ value: 'a- b', start: 3, end: 3 });
  });
});
