/* sw.js — offline cache. Bump VERSION (and util.js VERSION) on each release.
 * Strategy: precache the app shell; cache-first for same-origin GETs.
 * A new worker waits until the user taps "Refresh" (message SKIP_WAITING). */
const VERSION = '2.0.0';
const CACHE = 'journal-' + VERSION;
const FILES = ['./', 'index.html', 'styles.css', 'theme-boot.js', 'app.js', 'util.js', 'db.js', 'theme.js', 'photos.js', 'entry.js', 'anxiety.js', 'anxinsights.js',
  'timeline.js', 'search.js', 'insights.js', 'settings.js', 'backup.js', 'pdf.js', 'report.js', 'connections.js', 'quicklog.js', 'about.js', 'checkin.js', 'now.js', 'review.js', 'day.js', 'demo.js', 'lock.js', 'manifest.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('journal-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
    const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return res;
  }).catch(() => req.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});
