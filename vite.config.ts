import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * Builds /sw.js from pwa/sw.js: the precache list is this build's actual output (hashed JS/CSS,
 * woff2 fonts) plus the shell files, and VERSION is a hash of that list, so every deploy that
 * changes the app ships a new worker (which triggers the "New version ready" toast).
 */
function serviceWorker(): Plugin {
  return {
    name: 'tyt-service-worker',
    apply: 'build',
    applyToEnvironment: (env) => env.name === 'client',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle)
        .filter((f) => /\.(js|css|woff2)$/.test(f))
        .map((f) => `/${f}`)
        .sort();
      const precache = [
        '/',
        ...built,
        '/manifest.webmanifest',
        '/icons/icon.svg',
        '/icons/icon-192.png',
        '/fonts/taka-600.woff2',
        '/fonts/taka-700.woff2',
      ];
      const html = bundle['index.html'];
      const htmlText = html && html.type === 'asset' ? String(html.source) : '';
      const version = createHash('sha256').update(precache.join('\n') + htmlText).digest('hex').slice(0, 12);
      const source = readFileSync('pwa/sw.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('[/*__PRECACHE__*/]', JSON.stringify(precache));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// One dev server: Vite serves the React app, and the Cloudflare plugin runs the Hono Worker
// (with a local D1) in workerd for /api/*.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // TYT_STATE: a separate local D1/state folder (E2E runs use throwaway ones; dev keeps .wrangler/state)
    cloudflare({ persistState: process.env.TYT_STATE ? { path: process.env.TYT_STATE } : true }),
    serviceWorker(),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    // Heavy effect code (particles, spirits, celebrations, charts) is split out and loaded on idle.
    chunkSizeWarningLimit: 250,
    rolldownOptions: {
      output: {
        // libraries change far less often than app code: separate chunks stay cached across deploys
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'motion', test: /node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)[\\/]/ },
          ],
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
});
