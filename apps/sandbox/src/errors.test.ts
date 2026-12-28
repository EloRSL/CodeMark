import { describe, expect, it } from 'vitest';
import { describeError } from './errors';

describe('Sandbox error descriptions', () => {
  it('includes the error message', () => {
    expect(describeError(new Error('Podman unavailable'))).toBe('Podman unavailable');
  });

  it('includes the cause of an error', () => {
    const error = new Error('Container cleanup failed', {
      cause: new Error('Container removal failed'),
    });

    expect(describeError(error)).toBe('Container cleanup failed: Container removal failed');
  });

  it('includes multiple causes of an error', () => {
    const error = new Error('Container execution and cleanup failed', {
      cause: new AggregateError([
        new Error('Sandbox readiness timeout'),
        new Error('Container removal failed'),
      ]),
    });

    expect(describeError(error)).toBe(
      'Container execution and cleanup failed: Sandbox readiness timeout; Container removal failed',
    );
  });

  it('does not expose arbitrary non-error values', () => {
    expect(describeError('sensitive value')).toBe('Unknown error');
  });

  it('does not expose arbitrary non-error causes', () => {
    const error = new Error('Request failed', {
      cause: 'sensitive value',
    });

    expect(describeError(error)).toBe('Request failed');
  });
});
