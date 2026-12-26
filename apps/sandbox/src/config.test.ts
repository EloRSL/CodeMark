import { describe, expect, it } from 'vitest';
import { readConfig } from './config';

const env = {
  SANDBOX_API_ORIGIN: 'https://example.test',
  SANDBOX_SECRET: 'test-secret',
  SANDBOX_IMAGE: `python@sha256:${'a'.repeat(64)}`,
};

describe('Sandbox configuration', () => {
  it('reads valid configuration', () => {
    expect(readConfig(env)).toEqual({
      origin: env.SANDBOX_API_ORIGIN,
      secret: env.SANDBOX_SECRET,
      image: env.SANDBOX_IMAGE,
    });
  });

  it.each(['SANDBOX_API_ORIGIN', 'SANDBOX_SECRET', 'SANDBOX_IMAGE'])(
    'rejects missing %s',
    (key) => {
      expect(() => readConfig({ ...env, [key]: undefined })).toThrow(`Missing ${key}`);
    },
  );

  it.each([
    'http://example.test',
    'https://user:password@example.test',
    'https://example.test/api',
    'https://example.test?key=value',
    'https://example.test#fragment',
  ])('rejects invalid API origin %s', (origin) => {
    expect(() => readConfig({ ...env, SANDBOX_API_ORIGIN: origin })).toThrow(
      'SANDBOX_API_ORIGIN must be an HTTPS origin',
    );
  });

  it('rejects an image without a pinned digest', () => {
    expect(() =>
      readConfig({
        ...env,
        SANDBOX_IMAGE: 'python:3.14.2-slim',
      }),
    ).toThrow('SANDBOX_IMAGE must be pinned by digest');
  });
});
