/* Service worker do Simulador TC (PC/navegador, tela aberta).
   App: cache-first para arquivos estáticos; index.html em network-first (sempre pega a versão nova quando online).
   Imagens em ./data/*.jpg ficam em cache separado (stc-img-v1), preenchido sob demanda. */
var CACHE='stc-v4';
var IMGCACHE='stc-img-v1';
var FILES=["./", "./index.html", "./app.js", "./sim.js", "./app-config.js", "./premium-web.js", "./manifest.webmanifest", "./data/catalog.json"];
/* domínios externos (assinatura/SDK): sem interceptação */
var EXTERNAL=/(^|\.)revenuecat\.com$|(^|\.)rev\.cat$|(^|\.)paddle\.com$|(^|\.)paddle\.io$|(^|\.)jsdelivr\.net$/i;
function isImg(u){ return /\/data\/[^\/]+\.jpg$/i.test(u.pathname); }
self.addEventListener('install',function(e){ e.waitUntil(
  caches.open(CACHE).then(function(c){ return c.addAll(FILES); })
  .then(function(){ return self.skipWaiting(); })); });
self.addEventListener('activate',function(e){ e.waitUntil(
  caches.keys().then(function(k){ return Promise.all(k.filter(function(n){ return n!==CACHE && n!==IMGCACHE; }).map(function(n){ return caches.delete(n); })); })
  .then(function(){ return self.clients.claim(); })); });
function networkFirst(r){
  return fetch(r).then(function(res){ if(res && res.ok){ var cp=res.clone(); caches.open(CACHE).then(function(c){ c.put('./index.html',cp); }); } return res; })
    .catch(function(){ return caches.open(CACHE).then(function(c){ return c.match('./index.html'); }).then(function(h){ return h || Response.error(); }); });
}
self.addEventListener('fetch',function(e){
  var r=e.request; if(r.method!=='GET') return;
  var u=new URL(r.url);
  if(u.origin!==location.origin || EXTERNAL.test(u.hostname)) return;   // domínios externos: sem interceptação
  if(r.mode==='navigate' || /(\/|\/index\.html)$/.test(u.pathname)){ e.respondWith(networkFirst(r)); return; }
  var cn = isImg(u) ? IMGCACHE : CACHE;
  e.respondWith(caches.match(r,{ignoreSearch:true}).then(function(hit){
    return hit || fetch(r).then(function(res){ if(res && res.ok){ var cp=res.clone(); caches.open(cn).then(function(c){ c.put(r,cp); }); } return res; }).catch(function(){ return Response.error(); });
  }));
});
