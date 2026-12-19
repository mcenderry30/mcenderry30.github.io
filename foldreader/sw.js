/* Fold Reader demo — offline cache. © 2026 Leigh McEnderry. All rights reserved. */
const CACHE='foldreader-2.0.3';
const FILES=[
  "./",
  "app.js",
  "art.js",
  "fonts/atkinson-hyperlegible-latin-400-normal.woff2",
  "fonts/atkinson-hyperlegible-latin-700-normal.woff2",
  "fonts/eb-garamond-latin-400-italic.woff2",
  "fonts/eb-garamond-latin-400-normal.woff2",
  "fonts/eb-garamond-latin-700-normal.woff2",
  "fonts/lexend-latin-400-normal.woff2",
  "fonts/lexend-latin-700-normal.woff2",
  "fonts/literata-latin-400-italic.woff2",
  "fonts/literata-latin-400-normal.woff2",
  "fonts/literata-latin-600-normal.woff2",
  "fonts/merriweather-latin-400-italic.woff2",
  "fonts/merriweather-latin-400-normal.woff2",
  "fonts/merriweather-latin-700-normal.woff2",
  "fonts/opendyslexic-latin-400-italic.woff2",
  "fonts/opendyslexic-latin-400-normal.woff2",
  "fonts/opendyslexic-latin-700-normal.woff2",
  "formats.js",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "index.html",
  "jszip.min.js",
  "manifest.webmanifest",
  "pdf.min.js",
  "pdf.worker.min.js",
];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)));});
