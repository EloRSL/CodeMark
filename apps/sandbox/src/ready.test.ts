import { describe, expect, it, vi } from 'vitest';
import { READY_MARKER } from './bootstrap';
import { createReadyHandshake } from './ready';

const encoder = new TextEncoder();

describe('Sandbox readiness handshake', () => {
  it('waits for the complete readiness signal', () => {
    const onReady = vi.fn();
    const onOutput = vi.fn();
    const handshake = createReadyHandshake(onReady, onOutput);

    const marker = encoder.encode(READY_MARKER);

    handshake.write(marker.subarray(0, 3));

    expect(handshake.isReady()).toBe(false);
    expect(onReady).not.toHaveBeenCalled();

    handshake.write(marker.subarray(3));

    expect(handshake.isReady()).toBe(true);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onOutput).not.toHaveBeenCalled();
  });

  it('preserves output following the readiness signal', () => {
    const onReady = vi.fn();
    const onOutput = vi.fn();
    const handshake = createReadyHandshake(onReady, onOutput);

    handshake.write(encoder.encode(READY_MARKER + 'Hello\n'));

    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onOutput).toHaveBeenCalledWith(encoder.encode('Hello\n'));
  });

  it('does not accept another readiness signal', () => {
    const onReady = vi.fn();
    const onOutput = vi.fn();
    const handshake = createReadyHandshake(onReady, onOutput);

    handshake.write(encoder.encode(READY_MARKER));
    handshake.write(encoder.encode(READY_MARKER));

    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onOutput).toHaveBeenCalledWith(encoder.encode(READY_MARKER));
  });

  it('rejects unexpected output before readiness', () => {
    const onReady = vi.fn();
    const onOutput = vi.fn();
    const handshake = createReadyHandshake(onReady, onOutput);

    expect(() => {
      handshake.write(encoder.encode('unexpected'));
    }).toThrow('Invalid sandbox readiness signal');

    expect(onReady).not.toHaveBeenCalled();
    expect(handshake.isReady()).toBe(false);
  });

  it('preserves binary output after readiness', () => {
    const onOutput = vi.fn();
    const handshake = createReadyHandshake(vi.fn(), onOutput);

    handshake.write(encoder.encode(READY_MARKER));

    const bytes = new Uint8Array([0, 255, 128]);

    handshake.write(bytes);

    expect(onOutput).toHaveBeenCalledWith(bytes);
  });
});
