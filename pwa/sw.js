/**
 * TrackYourTution service worker (template). vite.config.ts fills in VERSION and PRECACHE at build
 * time and emits the result as /sw.js; it is never used in dev.
 *
 * What it does:
 *  - Precaches the app shell for this build (index, hashed JS/CSS, fonts, icons, manifest), so the
 *    app opens offline and starts instantly.
 *  - NEVER caches /api/*: tuition and money data are only ever in memory, never stored on the
 *    device by the worker. API requests go straight to the network.
 *  - Navigations: network first (always the newest index.html), the precached shell when offline.
 *  - A new deploy = a new VERSION = a new worker. It waits until the page says "skip-waiting"
 *    (the "New version ready · Reload" toast), then takes over and drops the old caches.
 */
const VERSION = '__VERSION__';
const CACHE = `tyt-shell-${VERSION}`;
const PRECACHE = [/*__PRECACHE__*/];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tyt-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/api') return; // never cached

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => (await caches.match('/', { cacheName: CACHE })) ?? Response.error()),
    );
    return;
  }

  // static files: hashed assets never change, so cache first; anything else falls through to network
  if (/^\/(assets|fonts|icons)\//.test(url.pathname) || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      caches.match(req, { cacheName: CACHE }).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok && url.pathname.startsWith('/assets/')) {
              const copy = res.clone();
              void caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
