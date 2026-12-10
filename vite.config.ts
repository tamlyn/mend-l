import { defineConfig } from 'vite';

export default defineConfig({
  build: { target: 'esnext' },
  esbuild: { target: 'esnext' },
  server: { port: 5180, strictPort: true },
});
