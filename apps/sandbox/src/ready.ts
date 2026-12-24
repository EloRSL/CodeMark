import { READY_MARKER } from './bootstrap';

export function createReadyHandshake(onReady: () => void, onOutput: (bytes: Uint8Array) => void) {
  const marker = new TextEncoder().encode(READY_MARKER);
  let matched = 0;
  let ready = false;

  return {
    write(bytes: Uint8Array): void {
      if (ready) {
        onOutput(bytes);
        return;
      }

      let offset = 0;

      while (offset < bytes.length && matched < marker.length) {
        if (bytes[offset] !== marker[matched]) {
          throw new Error('Invalid sandbox readiness signal');
        }

        matched++;
        offset++;
      }

      if (matched === marker.length) {
        ready = true;
        onReady();

        if (offset < bytes.length) {
          onOutput(bytes.subarray(offset));
        }
      }
    },

    isReady(): boolean {
      return ready;
    },
  };
}
