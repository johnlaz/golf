// Offline cache: the whole game is static files, so cache them all and refresh in the background.
const VERSION = 'links-18';
const SHELL = ['./', 'index.html', 'manifest.json', 'js/game.js', 'js/physics.js', 'js/course.js', 'js/scene.js', 'js/golfer.js', 'js/sound.js', 'js/camera.js', 'js/gamepad.js',
  'vendor/three.module.js', 'vendor/three.core.js', 'vendor/Sky.js', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(r, { ignoreSearch: true });
    const net = fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});
