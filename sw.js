/* 나만의 영어 공부 — 오프라인 캐시
   · 화면(HTML)·코드(CSS/JS)와 학습 내용(data/days.json)은 네트워크 우선 —
     새 버전이 새로고침에 바로, 그리고 서로 어긋나지 않고 반영됩니다.
   · 그 밖의 그림·아이콘은 캐시 우선. 온라인이 안 되면 캐시로 동작합니다. */
const CACHE = 'english-v10';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './sync.js',
  './app.js',
  './manifest.json',
  './icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];
const DATA_FILES = ['/data/days.json'];

function putInCache(request, response) {
  if (!response || !response.ok) return response;
  const copy = response.clone();
  caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
  return response;
}

/* 지금 받아 보고, 안 되면 캐시에서 (화면이면 index.html까지) */
function networkFirst(request, isNavigate) {
  return fetch(request, { cache: 'no-store' })
    .then((response) => putInCache(request, response))
    .catch(() => caches.match(request).then((hit) => {
      if (hit) return hit;
      if (isNavigate) return caches.match('./index.html').then((idx) => idx || Response.error());
      return Response.error();
    }));
}

function cacheFirst(request) {
  return caches.match(request).then((hit) => {
    if (hit) return hit;
    return fetch(request).then((response) => putInCache(request, response))
      .catch(() => Response.error());
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(SHELL.map((url) =>
        fetch(new Request(url, { cache: 'reload' }))
          .then((res) => (res && res.ok ? cache.put(url, res) : null))
          .catch(() => null)
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigate = request.mode === 'navigate';
  const isFresh = /\.(?:html|css|js)$/.test(url.pathname);
  const isData = DATA_FILES.some((name) => url.pathname.endsWith(name));

  if (isNavigate || isFresh || isData) {
    event.respondWith(networkFirst(request, isNavigate));
    return;
  }

  event.respondWith(cacheFirst(request));
});
