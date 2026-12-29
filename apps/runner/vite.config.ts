import { readFileSync, createReadStream } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import type { ServerResponse } from 'node:http';

const require = createRequire(import.meta.url);
const clearStorage = (_req: unknown, res: ServerResponse) => {
  res.setHeader('Clear-Site-Data', '"storage"');
  res.setHeader('Cache-Control', 'no-store');
  res.end('ok');
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const appOrigin = env.VITE_APP_ORIGIN || 'http://localhost:5173';

  const pyodideDir = dirname(require.resolve('pyodide'));
  const manifest = JSON.parse(readFileSync(join(pyodideDir, 'package.json'), 'utf8')) as {
    version: string;
  };
  const pyodideFiles = [
    'pyodide.mjs',
    'pyodide.asm.mjs',
    'pyodide.asm.wasm',
    'pyodide-lock.json',
    'python_stdlib.zip',
  ];
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'", // eval: JavaScript solutions (S56)
    "connect-src 'self'",
    "worker-src 'self'",
    `frame-ancestors ${appOrigin}`,
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ');

  return {
    publicDir: false,

    server: {
      port: 5174,
      strictPort: true,
      headers: {
        'Content-Security-Policy': csp,
      },
    },

    preview: {
      headers: {
        'Content-Security-Policy': csp,
      },
    },

    define: {
      'import.meta.env.VITE_APP_ORIGIN': JSON.stringify(appOrigin),
      'import.meta.env.VITE_PYODIDE_VERSION': JSON.stringify(manifest.version),
    },

    optimizeDeps: {
      exclude: ['pyodide'],
    },

    plugins: [
      {
        name: 'runner-clear-storage',

        configureServer(server) {
          server.middlewares.use('/clear.txt', clearStorage);
        },

        configurePreviewServer(server) {
          server.middlewares.use('/clear.txt', clearStorage);
        },
      },

      {
        name: 'runner-pyodide-assets',

        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const file = req.url?.split('?')[0]?.slice(1);

            if (!file || !pyodideFiles.includes(file)) {
              next();
              return;
            }

            res.setHeader(
              'Content-Type',
              file.endsWith('.mjs')
                ? 'text/javascript'
                : file.endsWith('.wasm')
                  ? 'application/wasm'
                  : file.endsWith('.json')
                    ? 'application/json'
                    : 'application/octet-stream',
            );

            createReadStream(join(pyodideDir, file)).pipe(res);
          });
        },

        generateBundle() {
          for (const file of pyodideFiles) {
            this.emitFile({
              type: 'asset',
              fileName: file,
              source: readFileSync(join(pyodideDir, file)),
            });
          }
        },
      },

      {
        name: 'runner-security-headers',
        apply: 'build',

        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'clear.txt',
            source: 'ok',
          });

          this.emitFile({
            type: 'asset',
            fileName: '_headers',
            source: `/*\n  Content-Security-Policy: ${csp}\n/clear.txt\n  Clear-Site-Data: "storage"\n`,
          });
        },
      },
    ],
  };
});
