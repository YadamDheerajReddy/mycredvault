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

/** Fetches the main font along with the code. Otherwise text waits until the code has run. */
function preloadFont(): Plugin {
  return {
    name: 'mcv-preload-font',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        const font = Object.keys(bundle ?? {}).find((name) => /\/inter-latin-wght-/.test(name));
        if (!font) throw new Error('The main font is missing from the build.');
        const attrs = { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '' };
        return [{ tag: 'link', attrs: { ...attrs, href: `/${font}` }, injectTo: 'head' }];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflareHeaders(), preloadFont()],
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
