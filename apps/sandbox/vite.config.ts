import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'node22',
    ssr: 'src/main.ts',
    outDir: 'dist',
    emptyOutDir: true,
    minify: false,
  },
  ssr: {
    noExternal: true,
    target: 'node',
  },
});
