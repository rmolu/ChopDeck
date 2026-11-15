// ChopDeck offline support. Only registered by the built app (never by the development server).
// It stores the app's own files so ChopDeck opens with no internet connection. It never touches
// your songs or projects: those live in the browser's database, not here.
const CACHE = 'chopdeck-app-v3';
// Stored copies are matched by address alone (some servers add a "Vary" header that would hide them).
const ANY = { ignoreVary: true };

self.addEventListener('install', (event) => {
  // Store every file of the app now, so the very next visit works offline (including parts that
  // load later, such as the MP3 encoder). A file that fails is simply fetched when first needed.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const list = await fetch('./precache.json', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : ['./']))
        .catch(() => ['./']);
      await Promise.all(list.map((path) => cache.add(new Request(path, { cache: 'reload' })).catch(() => undefined)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('chopdeck-app-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Files with a fingerprint in their name never change: answer from the cache, fetch once.
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(request, ANY);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      }),
    );
    return;
  }

  // Everything else (the page itself, icons, the manifest): the network first, so updates arrive
  // as soon as you are online; the stored copy when you are not.
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      try {
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      } catch (err) {
        const hit = (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) ?? (request.mode === 'navigate' ? await cache.match('./', ANY) : undefined);
        if (hit) return hit;
        throw err;
      }
    }),
  );
});
