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

  it('puts the bullet at the start of the line, and leaves the cursor where it was', () => {
    expect(formatMarkdown('x\nab', 4, 4, 'list')).toEqual({ value: 'x\n- ab', start: 6, end: 6 });
    expect(formatMarkdown('', 0, 0, 'list')).toEqual({ value: '- ', start: 2, end: 2 });
    expect(formatMarkdown('\nab', 0, 0, 'list')).toEqual({ value: '- \nab', start: 2, end: 2 });
    expect(formatMarkdown('one\ntwo', 1, 5, 'list').value).toBe('- one\n- two');
  });

  it('keeps the spaces around the selection outside the marks', () => {
    expect(formatMarkdown('a two b', 1, 6, 'bold')).toEqual({
      value: 'a **two** b',
      start: 4,
      end: 7,
    });
  });
});
