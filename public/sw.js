// Keeps the crew app, the map, the road graph and the clinical rules on the phone, so a crew can
// open it and match a patient with no signal at all. test/files.test.js checks that nothing is missing.
const CACHE = 'tayaar-4', SLOW = 2500; // ms to wait for a weak network before using the copy on the phone
const FILES = [
  '/crew', '/style.css', '/app.js', '/ui.js', '/link.js', '/local.js', '/state.js', '/engine.js', '/map.js', '/parts.js', '/i18n.js', '/sound.js', '/qr.js', '/screens/crew.js',
  '/city.json', '/roads.json', '/map.json', '/clinical.json', '/icon.svg', '/app.webmanifest',
  '/fonts/mukta-latin-400.woff2', '/fonts/mukta-latin-600.woff2', '/fonts/mukta-latin-800.woff2', '/fonts/mukta-devanagari-400.woff2', '/fonts/mukta-devanagari-600.woff2', '/fonts/mukta-devanagari-800.woff2',
];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const saved = () => caches.match(u.pathname).then(r => r || (e.request.mode === 'navigate' ? caches.match('/crew') : undefined));
  const fresh = fetch(e.request).then(r => { if (r.ok && FILES.includes(u.pathname)) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(u.pathname, copy))); } return r; });
  const late = new Promise(ok => setTimeout(ok, SLOW)).then(saved); // undefined when there is no copy: then keep waiting for the network
  e.respondWith(Promise.race([fresh, late.then(r => r || fresh)]).catch(() => saved()).then(r => r || Response.error()));
});
