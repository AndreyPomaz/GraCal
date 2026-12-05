const CACHE_NAME = 'grass-v36-modular';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './data.js',
  './app.config.js',
  './dom.guards.js',
  './calc.module.js',
  './projects.module.js',
  './diary.module.js',
  './pants.module.js',
  './sync.module.js',
  './theme.runtime.js',
  './calc.runtime.js',
  './projects.runtime.js',
  './diary.runtime.js',
  './photo.runtime.js',
  './sync.runtime.js',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png',
  './icon-192.svg',
  './icon-512.svg'
];

const STATIC_ASSET_KEYS = new Set(ASSETS);

function isFirebaseRequest(url) {
  return url.includes('firebasedatabase.app') || url.includes('firebaseio.com');
}

function getUrlSafe(rawUrl) {
  try {
    return new URL(rawUrl);
  } catch (e) {
    return null;
  }
}

function isHttpRequest(request) {
  const parsed = getUrlSafe(request.url);
  if (!parsed) return false;
  return parsed.protocol === 'http:' || parsed.protocol === 'https:';
}

function canCacheRequest(request) {
  const parsed = getUrlSafe(request.url);
  if (!parsed) return false;
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  return parsed.origin === self.location.origin;
}

function toAssetCandidates(requestUrl) {
  const url = new URL(requestUrl);
  const pathname = url.pathname || '/';
  const normalizedPath = pathname.startsWith('/') ? pathname.slice(1) : pathname;
  const candidates = new Set();

  if (pathname === '/' || normalizedPath === '') {
    candidates.add('./');
    candidates.add('./index.html');
    candidates.add('/index.html');
  } else {
    candidates.add(pathname);
    candidates.add(`./${normalizedPath}`);
  }

  return Array.from(candidates);
}

function isStaticAssetRequest(request) {
  const candidates = toAssetCandidates(request.url);
  return candidates.some((key) => STATIC_ASSET_KEYS.has(key));
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && canCacheRequest(request)) {
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, response.clone());
  }
  return response;
}

async function networkFirst(request, fallbackToIndex = false) {
  try {
    const response = await fetch(request);
    if (response && response.ok && canCacheRequest(request)) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch (e) {
    const cached = await caches.match(request);
    if (cached) return cached;
    if (fallbackToIndex) {
      return caches.match('./index.html');
    }
    return Response.error();
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (!isHttpRequest(e.request)) return;

  if (isFirebaseRequest(e.request.url)) {
    e.respondWith(fetch(e.request));
    return;
  }

  if (e.request.mode === 'navigate') {
    e.respondWith(networkFirst(e.request, true));
    return;
  }

  if (isStaticAssetRequest(e.request)) {
    e.respondWith(cacheFirst(e.request));
    return;
  }

  e.respondWith(networkFirst(e.request, false));
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
