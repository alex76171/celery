// Lessn web app offline cache: the app page is loaded from the network when possible (so updates arrive at once)
// and from the cache when offline. Logins, chats and the proxy are never cached.
const CACHE = 'lessn-app-v1';
const SHELL = ['/app', '/app-icon-180.png', '/app-icon-192.png', '/app-icon-512.png', '/app-manifest.json'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  const page = r.mode === 'navigate' && (u.pathname === '/app' || u.pathname === '/app/' || u.pathname === '/app/index.html');
  if (page) {
    e.respondWith(fetch(r).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/app', copy)); } return res; })
      .catch(() => caches.match('/app').then((m) => m || new Response('Lessn is offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } }))));
    return;
  }
  if (SHELL.includes(u.pathname)) e.respondWith(caches.match(r).then((m) => m || fetch(r)));
});
