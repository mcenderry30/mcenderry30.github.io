// Keeps the app itself available offline, so your own files still play without internet.
const C = 'singify-17', F = ['./', 'index.html', 'style.css', 'app.js', 'lyrics.js', 'room.js', 'cam.js', 'score.js', 'walls.js', 'align.js', 'walls/plasma.jpg', 'walls/dance.jpg', 'walls/ribbons.jpg', 'walls/aurora.jpg', 'walls/tunnel.jpg', 'walls/floor.jpg', 'sound.js', 'yaml.min.js', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-180.png', 'icon-512.png', 'fonts/lexend-latin-wght-normal.woff2', 'fonts/lexend-latin-ext-wght-normal.woff2', 'fonts/gochi-hand-latin-400-normal.woff2', 'demo/lungs-out.mp3', 'demo/lungs-out.lrc'];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(F.map(f => new Request(f, { cache: 'reload' }))))); });
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && /^(singify|lungs-out)-/.test(x)).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.status === 200) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.open(C).then(c => c.match(e.request, { ignoreSearch: true }))));
});
