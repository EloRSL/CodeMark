import { LIMITS } from '@codemark/contracts';

/** Captures a bounded prefix of an output stream without storing excess bytes. */
export function createOutputBuffer() {
  const buffer = new Uint8Array(LIMITS.storedOutputBytes);
  let length = 0;

  return {
    write(bytes: Uint8Array): void {
      const count = Math.min(bytes.length, buffer.length - length);

      buffer.set(bytes.subarray(0, count), length);
      length += count;
    },

    text(): string {
      const decoder = new TextDecoder('utf-8', {
        ignoreBOM: true,
      });

      // Drop an incomplete UTF-8 sequence at the byte limit.
      const text = decoder.decode(buffer.subarray(0, length), { stream: true });

      // Invalid UTF-8 may expand when decoded into replacement characters.
      const encoded = new Uint8Array(LIMITS.storedOutputBytes);

      const { read } = new TextEncoder().encodeInto(text, encoded);

      return text.slice(0, read);
    },
  };
}
