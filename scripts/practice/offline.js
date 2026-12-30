// Only this practice page and its art are eligible for offline playback.
const scopeKey="campus:"+urls[0];
const cacheName=scopeKey+":"+urls.find(path=>path.endsWith(".js"));
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  const queue=[...urls];
  async function save(){
    while(queue.length){
      const path=queue.shift();
      await cache.add(new Request(path,{credentials:"omit",cache:path===urls[0]?"reload":"force-cache",priority:"low"}));
    }
  }
  await Promise.all([save(),save(),save()]);
  await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  const old=(await caches.keys()).filter(k=>k===scopeKey || (k.startsWith(scopeKey+":")&&k!==cacheName));
  await self.clients.claim();
  if(!old.length)return;
  await Promise.all(old.map(key=>caches.delete(key)));
  // The previous worker served cached HTML. Refresh just those practice tabs.
  for(const tab of await self.clients.matchAll({type:"window"})){
    if(new URL(tab.url).pathname===urls[0])void tab.navigate(tab.url).catch(()=>{});
  }
})()));
self.addEventListener("fetch",event=>{
  const u=new URL(event.request.url);
  if(event.request.method!=="GET"||u.origin!==self.location.origin||u.search||!urls.includes(u.pathname))return;
  event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(u.pathname))||fetch(event.request)));
});
