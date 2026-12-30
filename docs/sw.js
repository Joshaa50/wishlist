const CACHE = 'wishlist-v23'
const SHELL = ['./', './style.css', './app.js', './store.js', './codes.js', './elsewhere.js', './history.js', './outfits.js', './people.js', './sizes.js', './manifest.webmanifest', './icons/icon-192.png']
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())))
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())))
// Newest version first, saved copy when offline. Only the app's own files are kept.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return
  // Safari shows a file as text when it comes through here, instead of downloading it.
  if (e.request.url.endsWith('.shortcut')) return
  e.respondWith(fetch(e.request).then((r) => {
    // A shared link arrives as ?text=…, which is only useful once.
    if (r.ok && !new URL(e.request.url).search) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) }
    return r
  }).catch(async () => (await caches.match(e.request)) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())))
})
self.addEventListener('push', (e) => {
  const d = e.data?.json() ?? {}
  e.waitUntil(self.registration.showNotification(d.title || 'Wishlist', { body: d.body || '', icon: './icons/icon-192.png' }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./'))))
})
