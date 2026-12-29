/* 江城宣讲汇 service worker — app-shell cache + offline navigation fallback.
 * Bump VERSION whenever the shell asset list or caching strategy changes. */
const VERSION = 'v9';
const SHELL_CACHE = `whu-talk-shell-${VERSION}`;
const OFFLINE_DOCUMENT = '/index.html';

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/native/event-time.js',
  '/native/core-aggregator.js',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL_ASSETS);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((key) => key.startsWith('whu-talk-shell-') && key !== SHELL_CACHE).map((key) => caches.delete(key)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Live data always comes from the network. The page keeps its own last-good
  // snapshot in localStorage, so caching /api here would only risk stale data.
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname === '/version.json') return;
  if (url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});

async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put(OFFLINE_DOCUMENT, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    const fallback = (await cache.match(OFFLINE_DOCUMENT)) || (await cache.match('/'));
    if (fallback) return fallback;
    return new Response(
      '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>暂时离线</title><body style="font-family:sans-serif;padding:32px;color:#102a20;background:#f4f0e5"><h1>暂时离线</h1><p>请恢复网络后重新打开江城宣讲汇。</p></body></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then(async (response) => {
      if (response && response.ok && response.type === 'basic') {
        await cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  const fresh = await network;
  return fresh || new Response('', { status: 504, statusText: 'Offline' });
}
