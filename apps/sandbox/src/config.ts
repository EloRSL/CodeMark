export function readConfig(env: NodeJS.ProcessEnv) {
  const origin = env.SANDBOX_API_ORIGIN;
  const secret = env.SANDBOX_SECRET;
  const image = env.SANDBOX_IMAGE;

  if (!origin) {
    throw new Error('Missing SANDBOX_API_ORIGIN');
  }

  if (!secret) {
    throw new Error('Missing SANDBOX_SECRET');
  }

  if (!image) {
    throw new Error('Missing SANDBOX_IMAGE');
  }

  let url: URL;

  try {
    url = new URL(origin);
  } catch {
    throw new Error('SANDBOX_API_ORIGIN must be an HTTPS origin');
  }

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('SANDBOX_API_ORIGIN must be an HTTPS origin');
  }

  if (!/@sha256:[0-9a-f]{64}$/.test(image)) {
    throw new Error('SANDBOX_IMAGE must be pinned by digest');
  }

  return {
    origin: url.origin,
    secret,
    image,
  };
}
