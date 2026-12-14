import { defineConfig } from 'vite';

export default defineConfig({
  // relative, so the build works from a subpath such as GitHub Pages
  base: './',
  build: {
    target: 'esnext',
    rollupOptions: { input: ['index.html', 'gallery.html'] },
  },
  esbuild: { target: 'esnext' },
  server: { port: 5180, strictPort: true },
  // three/webgpu bundles its own copy of the core, so point bare 'three' at it
  // rather than loading the core twice
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
});
