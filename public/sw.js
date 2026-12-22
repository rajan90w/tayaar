// Keeps the app, the road graph and the clinical rules on the device, so matching works with no signal.
const C = 'tayaar-2', F = ['/crew', '/style.css', '/app.js', '/engine.js', '/state.js', '/local.js', '/map.js', '/city.json', '/roads.json', '/clinical.json', '/icon.svg', '/fonts/mukta-latin-400.woff2', '/fonts/mukta-latin-600.woff2', '/fonts/mukta-latin-800.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(u.pathname, k)); } return r; }).catch(() => caches.match(u.pathname).then(r => r || caches.match('/crew'))));
});
