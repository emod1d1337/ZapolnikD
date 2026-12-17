/* Generated at build time. Cache public resources only. */
const VERSION = '__BUILD_VERSION__';
const SHELL = 'zhyldam-shell-' + VERSION;
const CATALOG = 'zhyldam-catalog-v1';
const PRECACHE = __PRECACHE_FILES__;
const publicCatalog = /^\/api\/venues(?:\/[a-zA-Z0-9-]+(?:\/menu)?)?$/;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(PRECACHE)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('zhyldam-shell-') && name !== SHELL) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => { if (event.data?.type === 'SKIP_WAITING') self.skipWaiting(); });
const offline = () => new Response(JSON.stringify({error:'Нет соединения с сервером. Повторите после подключения.'}), {status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
async function catalog(request) {
  const cache = await caches.open(CATALOG);
  try {
    const response = await fetch(request, {cache:'no-store',credentials:'omit'});
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      try { await cache.put(request, response.clone()); } catch { /* storage may be full */ }
      return response;
    }
    if (response.status < 500) return response;
  } catch { /* fallback only for public reads */ }
  const old = await cache.match(request);
  if (!old) return offline();
  const headers = new Headers(old.headers); headers.set('X-Zhyldam-Offline','1');
  return new Response(old.body,{status:200,headers});
}
self.addEventListener('fetch', event => {
  const request = event.request; const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== 'GET' || request.headers.has('Authorization')) return;
  if (publicCatalog.test(url.pathname)) { event.respondWith(catalog(request)); return; }
  // Never cache account, order, payment, health or other dynamic API responses.
  if (url.pathname.startsWith('/api/') || url.pathname === '/health') return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      const shell = await cache.match('/index.html');
      if (shell) return shell;
      try { return await fetch(request); } catch { return new Response('Приложение недоступно без подключения.',{status:503}); }
    })()); return;
  }
  if (PRECACHE.includes(url.pathname) && !url.search) {
    event.respondWith(caches.open(SHELL).then(async cache => (await cache.match(url.pathname)) || fetch(request)));
  }
});
// Web Push is delivered by the browser even without an open application window.
self.addEventListener('push', event => {
  let data={};try{data=event.data?.json()||{}}catch{}
  const id=typeof data.orderId==='string'&&/^[0-9a-f-]{36}$/i.test(data.orderId)?data.orderId:null;
  event.waitUntil(self.registration.showNotification('Жылдам',{body:typeof data.body==='string'?data.body:'Статус заказа изменился',icon:'/icon-192.png',badge:'/icon-192.png',tag:id?'order-'+id:'order-update',data:{orderId:id}}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();const id=event.notification.data?.orderId;
  const url=new URL('/#tracking',self.location.origin);if(typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id))url.hash='tracking?order='+encodeURIComponent(id);
  event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const client=windows.find(c=>new URL(c.url).origin===self.location.origin);if(client){await client.focus();client.postMessage({type:'OPEN_ORDER',id});return;}await self.clients.openWindow(url.href);})());
});
