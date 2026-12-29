// Service worker: lets Poop Finder open with no signal.
//
// - Pages (index.html): network first, so a new release shows up straight away;
//   the saved copy is used only when the network fails.
// - Built files in assets/ have a content hash in their name and never change, so they
//   are served from the cache once saved.
// - Map tiles, OpenStreetMap data and Supabase are other sites: never touched here.
//   The app keeps its own offline copy of bathrooms and codes (src/lib/offlineCache.js).

const VERSION = 'v2';
const SHELL = `poop-finder-shell-${VERSION}`;
const ASSETS = `poop-finder-assets-${VERSION}`;
const SHELL_FILES = ['./', './index.html', './icon.svg', './icon-192.png', './manifest.webmanifest'];
const MAX_ASSETS = 40;
// Saved files are matched by URL only: script requests carry an Origin header that
// servers may 'Vary' on, which would otherwise make every saved copy miss.
const MATCH = { ignoreVary: true };

/** Save the page, its built files, and the files those load later (e.g. the Supabase chunk). */
async function precache() {
  const shell = await caches.open(SHELL);
  await shell.addAll(SHELL_FILES);
  const html = await (await shell.match('./index.html')).text();
  const assets = new Set([...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => `./${m[1]}`));
  const cache = await caches.open(ASSETS);
  for (const url of [...assets]) {
    if (!url.endsWith('.js')) continue;
    const res = await fetch(url);
    if (!res.ok) continue;
    const js = await res.clone().text();
    await cache.put(url, res);
    // Lazily loaded chunks, e.g. import("./supabaseBackend-AbCd1234.js") (hashed names only).
    for (const m of js.matchAll(/["'`]\.\/([\w-]+-[\w-]{8}\.(?:js|css))["'`]/g)) assets.add(`./assets/${m[1]}`);
  }
  await Promise.all([...assets].map(async (url) => (await cache.match(url, MATCH)) || cache.add(url).catch(() => {})));
}

async function trimAssets() {
  const cache = await caches.open(ASSETS);
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(key);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('poop-finder-') && k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL).then((c) => c.put('./index.html', copy));
          }
          return res;
        })
        .catch(async () => (await caches.match('./index.html', MATCH)) || Response.error()),
    );
    return;
  }

  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(req, MATCH).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(ASSETS).then((c) => c.put(req, copy)).then(trimAssets);
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Icons, manifest and other small files: cached copy first, refreshed in the background.
  event.respondWith(
    caches.match(req, MATCH).then((hit) => {
      const fresh = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit || Response.error());
      return hit || fresh;
    }),
  );
});
