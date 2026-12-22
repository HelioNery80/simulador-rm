/* Service worker do Simulador RM (PC/navegador, tela aberta). Build: 5c179c8c
   App: cache-first para arquivos estáticos; index.html em network-first (sempre pega a versão nova quando online).
   Volumes vol/*.srv ficam em cache separado (srm-paid-vol-v1), que sobrevive às atualizações do app. */
var CACHE='srm-paid-v4';
var VOLCACHE='srm-paid-vol-v1';
var DEFAULT_VOL='./vol/icbm152.dc3c7e0d.srv';
var FILES=["./", "./index.html", "./volstore.js", "./vol/manifest.json", "./app-config.js", "./premium-web.js", "./mobile.css", "./mobile.js", "./acquire.js", "./desktop.css", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png"];
var EXTERNAL=/(^|\.)revenuecat\.com$|(^|\.)stripe\.com$|(^|\.)stripe\.network$/i;
function isVol(u){ return /\/vol\/[^\/]+\.srv$/.test(u.pathname); }
self.addEventListener('install',function(e){ e.waitUntil(
  caches.open(CACHE).then(function(c){ return c.addAll(FILES); })
  .then(function(){ return caches.open(VOLCACHE).then(function(c){ return c.match(DEFAULT_VOL).then(function(h){ return h || c.add(DEFAULT_VOL); }); }).catch(function(){}); })   // volume padrão (crânio): melhor esforço
  .then(function(){ return self.skipWaiting(); })); });
self.addEventListener('activate',function(e){ e.waitUntil(
  caches.keys().then(function(k){ return Promise.all(k.filter(function(n){ return n!==CACHE && n!==VOLCACHE; }).map(function(n){ return caches.delete(n); })); })
  .then(function(){   // poda volumes que o manifest atual não usa mais
    return caches.open(CACHE).then(function(c){ return c.match('./vol/manifest.json'); }).then(function(r){ return r?r.json():null; }).then(function(m){
      if(!m||!m.volumes) return; var keep={}; Object.keys(m.volumes).forEach(function(id){ keep[m.volumes[id].file]=1; });
      return caches.open(VOLCACHE).then(function(vc){ return vc.keys().then(function(ks){ return Promise.all(ks.filter(function(q){ return !keep[new URL(q.url).pathname.split('/').pop()]; }).map(function(q){ return vc.delete(q); })); }); }); }).catch(function(){}); })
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
  var cn = isVol(u) ? VOLCACHE : CACHE;
  e.respondWith(caches.match(r,{ignoreSearch:true}).then(function(hit){
    return hit || fetch(r).then(function(res){ if(res && res.ok){ var cp=res.clone(); caches.open(cn).then(function(c){ c.put(r,cp); }); } return res; }).catch(function(){ return Response.error(); });
  }));
});
