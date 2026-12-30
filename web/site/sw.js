// Keeps one copy of the game on the phone, so single player works without internet. With internet
// the newest version is used, because everyone at an online table needs the same one.
const NAME = 'blazin-blackjack-BUILD';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((n) => n.startsWith('blazin-blackjack-') && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});

/** The page itself: the newest there is, unless the internet is slow or gone. Then the kept copy. */
async function page(request) {
  const cache = await caches.open(NAME);
  const kept = await cache.match('./');
  const fresh = fetch(request.url.split('#')[0], { cache: 'no-cache', credentials: 'same-origin' }).then((answer) => {
    if (!answer.ok) throw new Error('not there');
    return cache.put('./', answer.clone()).then(() => answer);
  });
  if (!kept) return fresh;
  fresh.catch(() => {});
  return Promise.race([fresh.catch(() => kept), new Promise((done) => setTimeout(() => done(kept), 4000))]);
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.mode === 'navigate') e.respondWith(page(e.request));
  else e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
