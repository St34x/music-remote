import { defineConfig } from 'vite';

// Relative asset paths: the same dist/ loads from the .ehpk and from the GitHub Pages sub-path
// (https://st34x.github.io/music-remote/), neither of which is a web root.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  server: { host: '0.0.0.0', port: 5173 },
});
