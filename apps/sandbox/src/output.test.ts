import { LIMITS } from '@codemark/contracts';
import { describe, expect, it } from 'vitest';
import { createOutputBuffer } from './output';

const encoder = new TextEncoder();

describe('createOutputBuffer', () => {
  it('returns empty output initially', () => {
    const output = createOutputBuffer();

    expect(output.text()).toBe('');
  });

  it('combines multiple output chunks in order', () => {
    const output = createOutputBuffer();

    output.write(encoder.encode('Hello'));
    output.write(encoder.encode(' world\n'));

    expect(output.text()).toBe('Hello world\n');
  });

  it('preserves non-English characters', () => {
    const output = createOutputBuffer();

    output.write(encoder.encode('Živjo, čšž 😀'));

    expect(output.text()).toBe('Živjo, čšž 😀');
  });

  it('preserves a UTF-8 character split across chunks', () => {
    const output = createOutputBuffer();
    const bytes = encoder.encode('č');

    output.write(bytes.subarray(0, 1));
    output.write(bytes.subarray(1));

    expect(output.text()).toBe('č');
  });

  it('accepts output exactly at the byte limit', () => {
    const output = createOutputBuffer();
    const text = 'x'.repeat(LIMITS.storedOutputBytes);

    output.write(encoder.encode(text));

    expect(output.text()).toBe(text);
  });

  it('discards output beyond the byte limit', () => {
    const output = createOutputBuffer();
    const text = 'x'.repeat(LIMITS.storedOutputBytes);

    output.write(encoder.encode(text + 'extra'));
    output.write(encoder.encode('more'));

    expect(output.text()).toBe(text);

    expect(encoder.encode(output.text()).length).toBe(LIMITS.storedOutputBytes);
  });

  it('drops an incomplete character at the byte limit', () => {
    const output = createOutputBuffer();
    const prefix = 'x'.repeat(LIMITS.storedOutputBytes - 1);

    output.write(encoder.encode(prefix + 'č'));

    expect(output.text()).toBe(prefix);
  });

  it('keeps decoded invalid UTF-8 within the byte limit', () => {
    const output = createOutputBuffer();

    output.write(new Uint8Array(LIMITS.storedOutputBytes).fill(255));

    expect(output.text()).toBe('\uFFFD'.repeat(Math.floor(LIMITS.storedOutputBytes / 3)));

    expect(encoder.encode(output.text()).length).toBeLessThanOrEqual(LIMITS.storedOutputBytes);
  });

  it('keeps separate output streams independent', () => {
    const stdout = createOutputBuffer();
    const stderr = createOutputBuffer();

    stdout.write(encoder.encode('output'));
    stderr.write(encoder.encode('error'));

    expect(stdout.text()).toBe('output');
    expect(stderr.text()).toBe('error');
  });

  it('can read the captured output repeatedly', () => {
    const output = createOutputBuffer();

    output.write(encoder.encode('čšž'));

    expect(output.text()).toBe('čšž');
    expect(output.text()).toBe('čšž');
  });
});
