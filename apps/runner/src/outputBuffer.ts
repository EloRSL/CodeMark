import { LIMITS } from '@codemark/contracts';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** Keeps the first LIMITS.storedOutputBytes of an output, and cuts no letter in half. */
export function createOutputBuffer() {
  const buffer = new Uint8Array(LIMITS.storedOutputBytes);
  let length = 0;

  return {
    write(bytes: Uint8Array): number {
      const count = Math.min(bytes.length, buffer.length - length);

      buffer.set(bytes.subarray(0, count), length);
      length += count;

      return bytes.length;
    },

    text(): string {
      const text =
        decoder.decode(buffer.subarray(0, length), { stream: true }) +
        decoder.decode().replace(/\uFFFD$/, '');

      return text.slice(0, encoder.encodeInto(text, new Uint8Array(LIMITS.storedOutputBytes)).read);
    },
  };
}
