const CACHE='weread-bridge-web-v8';
const ASSETS=['./','./index.html','./style.css','./app.js','./cover.js','./downloads.js','./converter.js','./worker.js','./icon.svg','./icon-192.png','./icon-512.png','./manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(ASSETS);await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys()){if(key!==CACHE&&key.startsWith('weread-bridge-'))await caches.delete(key);}await self.clients.claim();})()));
self.addEventListener('fetch',event=>{if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;event.respondWith(fetch(event.request).catch(async()=>await caches.match(event.request)||Response.error()));});
