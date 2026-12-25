// Netz zuerst, Cache als Rückfall: online immer aktuell, offline trotzdem nutzbar.
const CACHE = 'quitt-33';
// Text- und Codeerkennung sind groß und ändern sich nie: erst beim ersten Scannen laden, dann behalten. Bei neuer Version hochzählen.
const READER = 'lesen-1';
const SHELL = ['./', 'datenschutz.html', 'privacy.html', 'css/style.css', 'js/app.js', 'js/logic.js', 'js/store.js', 'js/icons.js', 'js/room.js', 'js/csv.js', 'js/push.js', 'js/push-config.js', 'js/lock.js', 'js/receipt.js', 'js/code-worker.js', 'js/help.js', 'js/help.en.js', 'js/i18n.js', 'js/en.js', 'js/screen.js', 'js/sync.js', 'js/backup.js', 'js/account.js',
  'js/firebase-config.js', 'js/vendor/firebase.js', 'js/vendor/uqr.js', 'js/vendor/jsqr.js',
  'fonts/bricolage.woff2', 'fonts/instrument.woff2', 'icons/icon.svg', 'icons/icon-192.png', 'manifest.webmanifest', 'manifest.en.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => /^(quitt|lesen)-/.test(k) && k !== CACHE && k !== READER).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('push', (e) => {
  let note = {};
  const german = /^de/.test(self.navigator.language);
  try { note = e.data.json(); } catch { /* trotzdem etwas anzeigen, das verlangen die Browser */ }
  e.waitUntil(self.registration.showNotification(note.title || 'Quitt', {
    body: note.body || (german ? 'Es gibt etwas Neues.' : 'There’s something new.'), icon: 'icons/icon-192.png', lang: note.lang || 'de', data: { gid: note.gid ?? '' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { gid } = e.notification.data ?? {};
  e.waitUntil((async () => {
    const [win] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (win) { await win.focus(); win.postMessage({ open: gid }); return; }
    await self.clients.openWindow(gid ? `./#zeige=${gid}` : './');
  })());
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (/\/js\/vendor\/(tesseract|zxing)\//.test(e.request.url)) {
    e.respondWith((async () => {
      const cache = await caches.open(READER);
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    })());
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { cache: 'no-cache' }); // nie alte und neue Dateien mischen
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true })
        ?? (e.request.mode === 'navigate' ? await cache.match('./') : undefined);
      if (hit) return hit;
      throw err;
    }
  })());
});
