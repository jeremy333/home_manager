/* Offline support: loads the newest version when online, the saved copy when not. */
const V='home-v10',SHELL=['./','./index.html','./config.js','./platform.js','./qrcode.js','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!=V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{if(e.request.method!='GET')return;const u=new URL(e.request.url),mine=u.origin==location.origin;
  if(!mine)return;
  const key=mine?new Request(u.origin+u.pathname):e.request;
  e.respondWith(fetch(e.request,mine?{cache:'no-cache'}:{}).then(r=>{if(r.ok||r.type=='opaque'){const c=r.clone();caches.open(V).then(x=>x.put(key,c))}return r})
    .catch(()=>caches.match(key,{ignoreSearch:true}).then(h=>h||caches.match('./'))))});
