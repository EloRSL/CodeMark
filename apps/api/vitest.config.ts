import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// API tests run in the Workers runtime with the Worker from wrangler.toml.
// test/setup.ts applies every migration to the fresh test database.

// Made-up values for the required secrets in wrangler.toml. The tests answer every provider
// request themselves. The bindings win over a .dev.vars; process.env (which wrangler reads
// only without a .dev.vars) silences its missing-secrets warning.
const oauthSecrets = {
  GOOGLE_CLIENT_ID: 'test-google-id',
  GOOGLE_CLIENT_SECRET: 'test-google-secret',
  GITHUB_CLIENT_ID: 'test-github-id',
  GITHUB_CLIENT_SECRET: 'test-github-secret',
};
Object.assign(process.env, oauthSecrets);

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      remoteBindings: false,
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        bindings: {
          APP_ENV: 'test',
          ...oauthSecrets,
          TEST_MIGRATIONS: await readD1Migrations(
            fileURLToPath(new URL('./drizzle', import.meta.url)),
          ),
        },
      },
    }),
  ],
  test: { name: 'api', setupFiles: ['./test/setup.ts'] },
}));
