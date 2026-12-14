/* Offline support: keeps the app itself on the phone. Shared data is kept offline by Firebase. */
const V='home-v2',SHELL=['./','./index.html','./config.js','./platform.js','./qrcode.js','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!=V).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{if(e.request.method!='GET')return;const u=new URL(e.request.url),mine=u.origin==location.origin;
  if(!mine&&!/fonts\.(googleapis|gstatic)\.com|accounts\.google\.com\/gsi\/client/.test(u.href))return;
  e.respondWith(caches.open(V).then(async c=>{const hit=await c.match(e.request,{ignoreSearch:mine});
    const net=fetch(e.request).then(r=>{if(r.ok||r.type=='opaque')c.put(mine?new Request(u.origin+u.pathname):e.request,r.clone());return r}).catch(()=>hit);
    return hit||net}))});
