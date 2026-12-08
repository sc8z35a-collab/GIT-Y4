/* NARROW-50 3-Story + Attic Offline PWA Service Worker */
const CACHE_NAME = 'narrow50-tower-aefa5d0869f0581a';

// Replaced automatically by scripts/postbuild.mjs during npm run build
const BUILT_ASSETS = [
  './assets/buildAirshipK113d-eVk4XJYD.js',
  './assets/buildDeepBasement3d-LFfH8Jva.js',
  './assets/buildNullErea3d-BXA0w-nx.js',
  './assets/buildVillage3d-DITAlhMg.js',
  './assets/dev-BDMhkLkJ.js',
  './assets/dev-CYEDBDUm.css',
  './assets/terrenoCacheIdb-CGV51Z5e.js',
  './assets/terrenoForestWorker-yCwjfF3J.js',
  './assets/terrenoGeomorphWorker-DG50UT2S.js',
  './assets/terrenoMap2d-Cuydy_Id.js',
  './assets/three-vendor-BBovbAod.js',
];

const CORE_PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  ...BUILT_ASSETS,
];

function safeCachePut(req, res) {
  if (!res || res.status !== 200 || res.type !== 'basic' || res.bodyUsed) return;
  const copy = res.clone();
  caches
    .open(CACHE_NAME)
    .then((c) => c.put(req, copy))
    .catch(() => {});
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_PRECACHE))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin !== self.location.origin) {
    return;
  }
  // Never intercept sw.js via cache-first so PWA updates always propagate immediately
  if (url.pathname.endsWith('/sw.js')) return;

  const isHtmlOrManifest =
    req.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html') ||
    url.pathname.endsWith('.webmanifest');

  if (isHtmlOrManifest) {
    // Network-first for HTML & manifest so GitHub Pages updates appear immediately while remaining offline-capable
    event.respondWith(
      fetch(req)
        .then((res) => {
          safeCachePut(req, res);
          return res;
        })
        .catch(() =>
          caches
            .match(req, { ignoreSearch: true })
            .then((hit) => hit || caches.match('./index.html', { ignoreSearch: true }))
            .then((hit) => hit || new Response('Offline', { status: 503, statusText: 'Service Unavailable' }))
        )
    );
    return;
  }

  // Cache-first for immutable hashed bundles (./assets/*), textures (./textures/*), and icons (./icons/*)
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          safeCachePut(req, res);
          return res;
        })
        .catch(() => new Response('Offline', { status: 503, statusText: 'Service Unavailable' }));
    })
  );
});
