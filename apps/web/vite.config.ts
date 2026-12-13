import { renderHeadersFile } from '@mcv/shared';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Writes dist/_headers so static files get the same headers as the Worker. */
function cloudflareHeaders(): Plugin {
  return {
    name: 'mcv-cloudflare-headers',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: renderHeadersFile() });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflareHeaders()],
  build: {
    assetsInlineLimit: 0, // the CSP blocks data: fonts and scripts
    modulePreload: { polyfill: false },
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
});
