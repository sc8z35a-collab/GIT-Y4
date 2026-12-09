/* NARROW-50 3-Story + Attic Offline PWA Service Worker */
const CACHE_NAME = 'narrow50-tower-0a2ee98c788269f0';

// Replaced automatically by scripts/postbuild.mjs during npm run build
const BUILT_ASSETS = [
  './assets/buildAirshipK113d-D3zKXJCO.js',
  './assets/buildDeepBasement3d-_Xivlpt4.js',
  './assets/buildNullErea3d-BTcbujob.js',
  './assets/buildVillage3d-QKhd1Ef5.js',
  './assets/dev-CCPSdNfj.js',
  './assets/dev-QT4CmsE9.css',
  './assets/partnerApexWorker-CQqQQyMg.js',
  './assets/terrenoCacheIdb-BP7KVHEO.js',
  './assets/terrenoForestWorker-CrKD8KlV.js',
  './assets/terrenoGeomorphWorker-9H5DeKm8.js',
  './assets/terrenoMap2d-_l5uXZyL.js',
  './assets/three-vendor-npIoSQ2_.js',
];

const CORE_PRECACHE = [
  './',
  './index.html',
  './ai-node.html',
  './reno-legion.html',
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
    url.pathname.endsWith('/ai-node.html') ||
    url.pathname.endsWith('/reno-legion.html') ||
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
