/* ===== Assinatura Premium — versão WEB/PC (RevenueCat Web Billing, @revenuecat/purchases-js) =====
   Espelha a API pública de premium.js (versão nativa Android/iOS), que não roda aqui.
   Regra: NUNCA libera premium por falha (chave ausente, SDK fora do ar, erro de rede, cache). */
(function(){
'use strict';
var C = window.APP_CONFIG || {};
var Cap = window.Capacitor;
var NATIVE = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
if(NATIVE) return;                                          // no app nativo vale premium.js
var SDK_URL = 'https://cdn.jsdelivr.net/npm/@revenuecat/purchases-js@1/+esm';
var KEY = C.rcKeyWeb;
/* chave ausente/placeholder => modo "sem cobrança": app abre normal, premium bloqueado com aviso */
var CONFIGURED = typeof KEY==='string' && KEY.length>4 && !/^REPLACE/i.test(KEY);
var KA = 'srm_rc_anon_v1', KU = 'srm_rc_uid_v1';          // id anônimo gerado / id usado após restaurar
var UNAVAIL = 'Assinatura indisponível no momento.';
var premium = false, offerings = null, mgmtUrl = null, loadingPlans = false;
var purchases = null, SDK = null, ERR = null, sdkP = null;
var memAnon = null, memUid = null;
var wrap = null, selPkg = null, buying = false;
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function usable(){ return CONFIGURED && !!purchases; }

var P_API = window.Premium = {
  isPremium: function(){ return premium; },
  isLockedRegion: function(id){ return !premium && (C.freeRegions||[]).indexOf(id) < 0; },
  openPaywall: function(reason){ showPaywall(reason); }, openLegal: function(){ showLegal(); },
  refresh: function(){ return loadInfo(); },
  _setPremium: function(v){ setPremium(v); }
};

/* ---------- identidade (appUserId) ---------- */
function anonId(){
  if(memAnon) return memAnon;
  var v = null; try{ v = localStorage.getItem(KA); }catch(e){}
  if(!v){
    try{ v = SDK && SDK.generateRevenueCatAnonymousAppUserId ? SDK.generateRevenueCatAnonymousAppUserId() : null; }catch(e){ v = null; }
    if(!v) v = 'srm_' + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)),function(b){return b.toString(16).padStart(2,'0');}).join(''));
    try{ localStorage.setItem(KA, v); }catch(e){}
  }
  memAnon = v; return v;
}
function currentId(){
  if(memUid) return memUid;
  var v = null; try{ v = localStorage.getItem(KU); }catch(e){}
  return v || anonId();
}
function saveUid(v){ memUid = v; try{ localStorage.setItem(KU, v); }catch(e){} }

/* ---------- SDK ---------- */
function loadSdk(){
  if(!CONFIGURED) return Promise.reject(new Error('sem chave'));
  if(purchases) return Promise.resolve(purchases);
  if(sdkP) return sdkP;
  sdkP = import(SDK_URL).then(function(m){
    var Pur = m.Purchases || (m.default && m.default.Purchases);
    if(!Pur || typeof Pur.configure !== 'function') throw new Error('sdk');
    SDK = Pur; ERR = m.ErrorCode || null;
    purchases = Pur.isConfigured() ? Pur.getSharedInstance()
      : Pur.configure({ apiKey: KEY, appUserId: currentId() });
    return purchases;
  }).catch(function(e){ sdkP = null; purchases = null; console.warn('RevenueCat Web SDK', e); throw e; });
  return sdkP;
}
function active(ci){ var e=ci && ci.entitlements && ci.entitlements.active; return !!(e && e[C.entitlement||'premium']); }
function setPremium(v){ v=!!v; var ch = v!==premium; premium=v; if(ch){ paintBadge(); try{ if(typeof refreshAll==='function') refreshAll(); }catch(e){} } }
/* só altera o estado com resposta válida do SDK; falha mantém o que já estava (nunca libera) */
var infoSeq=0;
function applyInfo(ci){ infoSeq++; mgmtUrl = (ci && ci.managementURL) || mgmtUrl; setPremium(active(ci)); return premium; }
function loadInfo(){
  if(!CONFIGURED) return Promise.resolve(premium);
  var my=++infoSeq;
  return loadSdk().then(function(p){ return p.getCustomerInfo(); })
    .then(function(ci){ if(my===infoSeq) applyInfo(ci); return premium; })
    .catch(function(){ return premium; });
}
var lastCheck=0;
function recheck(){ var now=Date.now(); if(now<waitUntil && !premium){ lastCheck=now; pollPay(); return; } if(now-lastCheck<30000) return; lastCheck=now; loadInfo(); }
/* privacidade: só consulta o RevenueCat no carregamento se este navegador JÁ tem um ID salvo (comprou/restaurou antes) */
function hasSavedId(){ try{ return !!(localStorage.getItem(KU)||localStorage.getItem(KA)); }catch(e){ return false; } }
/* pagamento em NOVA ABA: Web Purchase Link do RevenueCat (checkout do Paddle numa página própria) */
var LINK = (typeof C.payLink==='string' && /^https:\/\/pay\.rev\.cat\//.test(C.payLink)) ? C.payLink.replace(/\/+$/,'') : '';
var waitUntil=0, pollT=null;
function payUrl(pkgId){ return LINK+'/'+encodeURIComponent(currentId())+'?package_id='+encodeURIComponent(pkgId||'$rc_annual'); }
function pollPay(){ clearTimeout(pollT); if(premium || Date.now()>waitUntil) return; loadInfo().then(function(v){ if(v){ waitUntil=0; try{ close(); }catch(e){} } }); pollT=setTimeout(pollPay,6000); }
function init(){
  try{
    paintBadge(); decorate();
    if(CONFIGURED && hasSavedId()) loadInfo();
    /* ao voltar o foco para a aba, confirma de novo a assinatura (ex.: comprou em outra aba) */
    window.addEventListener('focus', function(){ if(CONFIGURED && hasSavedId()) recheck(); });
    document.addEventListener('visibilitychange', function(){ if(!document.hidden && CONFIGURED && hasSavedId()) recheck(); });
  }catch(e){ console.warn('premium-web init', e); }
}

/* ---------- bloqueios ---------- */
var lastFree = (C.freeRegions&&C.freeRegions[0])||'cranio';
function guardRegion(){
  try{
    if(typeof state==='undefined' || typeof REGIONS==='undefined') return;
    if(P_API.isLockedRegion(state.regionId)){
      var bad=state.regionId; state.regionId=lastFree; try{ applyRegionDefaults(); }catch(e){}
      var nm=(REGIONS.filter(function(r){return r.id===bad;})[0]||{}).name||bad;
      setTimeout(function(){ showPaywall('A região “'+nm+'” é exclusiva para assinantes.'); },0);
    } else lastFree=state.regionId;
  }catch(e){}
}
var wrapTries=0;
(function wrapRefresh(){
  if(typeof refreshAll!=='function'){ if(++wrapTries<100) setTimeout(wrapRefresh,200); return; }
  if(refreshAll.__prem) return;
  var orig=refreshAll; var w=function(){ guardRegion(); var r=orig.apply(this,arguments); decorate(); return r; }; w.__prem=1;
  try{ window.refreshAll=w; }catch(e){} try{ refreshAll=w; }catch(e){}
})();
function decorate(){
  try{
    if(typeof REGIONS==='undefined') return;
    var nodes=document.querySelectorAll('#regionList > *, #regionSelectedHeader');
    nodes.forEach(function(n){ if(n.__lk) return; var t=n.textContent||'';
      REGIONS.forEach(function(r){ if(P_API.isLockedRegion(r.id) && t.indexOf(r.name)>=0 && !n.querySelector('.prem-lock')){ var s=document.createElement('span'); s.className='prem-lock'; s.textContent=' 🔒'; s.title='Exclusivo para assinantes'; n.appendChild(s); } });
    });
    if(premium) document.querySelectorAll('.prem-lock').forEach(function(x){x.remove();});
  }catch(e){}
}
document.addEventListener('click',function(ev){
  var t=ev.target&&ev.target.closest&&ev.target.closest('#ilabBtn,#stuBtn'); if(!t||premium) return;
  var lab=t.id==='ilabBtn'; if((lab&&C.lockLab===false)||(!lab&&C.lockStudio===false)) return;
  ev.stopPropagation(); ev.preventDefault(); showPaywall((lab?'O Lab de Imagem':'O Estúdio de Imagem/Dados')+' é exclusivo para assinantes.');
},true);
/* região lista é recriada: observa */
try{ new MutationObserver(function(){ clearTimeout(decorate._t); decorate._t=setTimeout(decorate,120); }).observe(document.body,{childList:true,subtree:true}); }catch(e){}

/* ---------- UI ---------- */
var css='#premBadge{position:fixed;right:12px;bottom:12px;z-index:2147483200;padding:7px 12px;border-radius:18px;border:1px solid #ffb84a;background:rgba(40,26,6,.94);color:#ffe2b0;font:700 12px system-ui;cursor:pointer;box-shadow:0 2px 10px #0008}'
+'#premBadge.on{border-color:#4be08a;color:#c9ffd9;background:rgba(6,40,22,.94)}'
+'#premWrap{position:fixed;inset:0;z-index:2147483600;background:rgba(2,5,10,.88);display:none;align-items:center;justify-content:center;font:14px system-ui;color:#e6eefc;padding:12px}'
+'#premBox{background:#0f1726;border:1px solid #34527a;border-radius:14px;max-width:460px;width:100%;max-height:96vh;overflow:auto;padding:18px}'
+'#premBox h2{margin:0 0 4px;font-size:20px;color:#ffd79a}#premBox .why{color:#ff9f9f;font-size:13px;margin:6px 0}'
+'#premBox ul{padding-left:18px;margin:8px 0;line-height:1.5}'
+'.premPlan{display:block;width:100%;text-align:left;margin:8px 0;padding:12px;border-radius:10px;border:2px solid #34527a;background:#14223a;color:#e6eefc;cursor:pointer;font:inherit}'
+'.premPlan.sel{border-color:#ffb84a;background:#2a1f0c}.premPlan b{font-size:16px}.premPlan small{display:block;color:#c3d3ec;font-size:13px;margin-top:2px}'
+'.premTag{float:right;background:#ffb84a;color:#241600;border-radius:10px;padding:1px 8px;font-size:11px;font-weight:700}'
+'#premGo{width:100%;margin-top:8px;padding:13px;border:0;border-radius:10px;background:#ffb84a;color:#241600;font:800 16px system-ui;cursor:pointer}#premGo[disabled]{opacity:.5;cursor:default}'
+'#premBox .lnk{background:none;border:0;color:#7db4ff;text-decoration:underline;cursor:pointer;font:13px system-ui;padding:4px}'
+'#premBox .fine{color:#a9bbd8;font-size:12.5px;line-height:1.45;margin-top:10px}#premMsg{min-height:18px;margin-top:6px;font-size:13px;color:#ffcf80}'
+'#premRestIn{width:100%;box-sizing:border-box;padding:9px;border-radius:8px;border:1px solid #34527a;background:#14223a;color:#e6eefc;font:14px system-ui}'
+'#premRestGo{margin-top:6px;width:100%;padding:10px;border:0;border-radius:8px;background:#7db4ff;color:#06203f;font:700 14px system-ui;cursor:pointer}';
var st=document.createElement('style'); st.textContent=css; document.head.appendChild(st);
var badge=document.createElement('button'); badge.id='premBadge'; badge.type='button'; document.body.appendChild(badge);
badge.onclick=function(){ if(premium) showLegal(); else showPaywall(); };
var info=document.createElement('button'); info.id='premInfo'; info.type='button'; info.textContent='ⓘ'; info.title='Sobre / Aviso legal'; info.setAttribute('aria-label','Sobre e aviso legal'); info.style.cssText='position:fixed;right:12px;bottom:52px;z-index:2147483200;width:32px;height:32px;border-radius:16px;border:1px solid #3d6aa6;background:rgba(10,20,36,.94);color:#cfe0ff;font:700 15px system-ui;cursor:pointer'; document.body.appendChild(info); info.onclick=showLegal;
function paintBadge(){
  badge.className = premium ? 'on' : '';
  badge.textContent = premium ? '⭐ Premium ativo' : (CONFIGURED ? '🔓 Seja Premium' : '🔒 Assinatura indisponível');
}
function close(){ wrap.style.display='none'; }
function openUrl(u){
  if(!u || !/^(https:|mailto:)/i.test(String(u))) return;
  try{ var a=document.createElement('a'); a.href=u; a.target='_blank'; a.rel='noopener'; document.body.appendChild(a); a.click(); a.remove(); }
  catch(e){ try{ window.open(u,'_blank'); }catch(_){} }
}
function manage(){ if(mgmtUrl) openUrl(mgmtUrl); }
wrap = document.createElement('div'); wrap.id='premWrap'; document.body.appendChild(wrap);

/* restaurar: o usuário informa o e-mail ou o ID usado na compra */
function restoreRowHtml(){
  return '<div id="premRestRow" style="display:none;margin-top:8px"><input id="premRestIn" type="text" autocomplete="off" placeholder="ID de restauração (veja em Sobre)"><button id="premRestGo" type="button">Restaurar</button></div>';
}
function wireRestore(msg){
  var tgl=wrap.querySelector('#premRestore') || wrap.querySelector('#lgRest');
  var row=wrap.querySelector('#premRestRow'), inp=wrap.querySelector('#premRestIn'), go=wrap.querySelector('#premRestGo');
  if(!tgl||!row) return;
  tgl.onclick=function(){ var show=row.style.display==='none'; row.style.display=show?'block':'none'; if(show&&inp) inp.focus(); };
  go.onclick=function(){ doRestore(inp.value, msg); };
}
function doRestore(val, msg){
  val=String(val||'').trim();
  if(!val||val.length<20||val.length>128||val.indexOf('@')>=0||!/^[\w$:.\-]+$/.test(val)){ msg.textContent='Informe o ID de restauração (não use e-mail).'; return; }
  if(!CONFIGURED){ msg.textContent=UNAVAIL; return; }
  msg.textContent='Restaurando…';
  var prev=currentId();
  loadSdk().then(function(p){
    return p.changeUser(val).then(function(ci){
      if(active(ci)){ saveUid(val); applyInfo(ci); msg.textContent='Assinatura restaurada!'; setTimeout(close,900); return; }
      return p.changeUser(prev).then(function(ci2){ setPremium(active(ci2)); msg.textContent='Nenhuma assinatura ativa encontrada para este ID.'; });
    });
  }).catch(function(){
    msg.textContent='Falha ao restaurar. Tente novamente.';
    try{ if(purchases && purchases.getAppUserId() !== prev) purchases.changeUser(prev).then(function(ci){ setPremium(active(ci)); }).catch(function(){}); }catch(e){}
  });
}

/* ---------- planos (offering 'default': $rc_monthly e $rc_annual) ---------- */
function pkgs(){
  var o = offerings && offerings.all && offerings.all['default'];
  var a = (o && o.availablePackages) || [];
  var f = a.filter(function(p){ return /^\$rc_(monthly|annual)$/i.test(p.packageType||''); });
  f.sort(function(x,y){ return isAnn(y)-isAnn(x); });
  return f;
}
function isAnn(p){ return !!p && /annual/i.test(p.packageType||''); }
function defPkg(pk){ for(var i=0;i<pk.length;i++){ if(isAnn(pk[i])) return pk[i]; } return pk[0]||null; }
function priceOf(p){ var b=(p&&p.rcBillingProduct)||{}, cp=b.currentPrice||b.price||{}; return cp.formattedPrice || b.currentPriceString || ''; }
function trialOf(p){
  try{
    var b=(p&&p.rcBillingProduct)||{}, so=b.defaultSubscriptionOption||{}, f=so.trial||so.freePhase||b.freeTrialPhase;
    if(!f) return '';
    var m=/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(f.periodDuration||(f.billingPeriod&&f.billingPeriod.iso8601)||'');
    if(!m) return C.trialText||'';
    var u=[[m[1],'ano','anos'],[m[2],'mês','meses'],[m[3],'semana','semanas'],[m[4],'dia','dias']];
    for(var i=0;i<u.length;i++){ var n=+u[i][0]; if(n) return n+' '+(n===1?u[i][1]:u[i][2])+' grátis'; }
    return '';
  }catch(e){ return ''; }
}
function plansHtml(pk){
  var h='';
  pk.forEach(function(p,i){
    var ann=isAnn(p), trial=trialOf(p), pr=priceOf(p);
    h+='<button type="button" class="premPlan'+(p===selPkg?' sel':'')+'" data-i="'+i+'">'+(ann?'<span class="premTag">MELHOR VALOR</span>':'')+'<b>'+(ann?'Anual':'Mensal')+' — '+esc(pr)+'/'+(ann?'ano':'mês')+'</b><small>'+(trial?esc(trial)+', depois ':'')+esc(pr)+(ann?' por ano':' por mês')+'. Renovação automática; cancele quando quiser.</small></button>';
  });
  return h;
}
function paintCta(){
  var g=wrap.querySelector('#premGo'), d=wrap.querySelector('#premCtaInfo');
  if(!g) return;
  if(!CONFIGURED){ g.disabled=true; g.textContent=UNAVAIL.replace(/\.$/,''); if(d) d.textContent=''; return; }
  if(!selPkg){ g.disabled=true; g.textContent=loadingPlans?'Carregando planos…':'Planos indisponíveis'; if(d) d.textContent=''; return; }
  var t=trialOf(selPkg), pr=priceOf(selPkg), per=isAnn(selPkg)?'ano':'mês';
  g.disabled=false;
  g.textContent=t?('Começar '+t.replace(' grátis','')+' grátis'):('Assinar por '+pr+'/'+per);
  if(d) d.textContent=(t?'Depois do teste, ':'')+'cobrança de '+pr+' por '+per+', renovada automaticamente. Cancele quando quiser.';
}
function renderPlans(){
  var box=wrap.querySelector('#premPlans');
  if(!box) return;
  var pk=pkgs();
  if(selPkg && pk.indexOf(selPkg)<0) selPkg=null;
  if(!selPkg) selPkg=defPkg(pk);
  if(!CONFIGURED) box.innerHTML='<div class="fine" style="font-size:13px">'+UNAVAIL+'</div>';
  else if(!pk.length) box.innerHTML='<div class="fine" style="font-size:13px">'+(loadingPlans?'Carregando planos…':'Não foi possível carregar os planos agora. Verifique a conexão e tente novamente.')+'</div>';
  else box.innerHTML=plansHtml(pk);
  box.querySelectorAll('.premPlan').forEach(function(b){
    b.onclick=function(){
      selPkg=pk[+b.dataset.i];
      box.querySelectorAll('.premPlan').forEach(function(x){ x.classList.toggle('sel', x===b); });
      paintCta();
    };
  });
  paintCta();
}
function refreshOfferings(){
  if(!CONFIGURED){ renderPlans(); return Promise.resolve(); }
  loadingPlans=true; renderPlans();
  return loadSdk().then(function(p){ return p.getOfferings(); })
    .then(function(o){ offerings=o; })
    .catch(function(){ offerings=null; })
    .then(function(){ loadingPlans=false; if(wrap.style.display!=='none') renderPlans(); });
}
function isCancel(e){
  var E=ERR;
  return !!e && ((!!E && e.errorCode!=null && E.UserCancelledError!=null && e.errorCode===E.UserCancelledError) || /cancel/i.test(String(e.message||'')));
}

/* ---------- telas ---------- */
function showLegal(){
  wrap.style.display='flex';
  wrap.innerHTML='<div id="premBox" role="dialog" aria-modal="true"><h2>Sobre / Aviso legal</h2><p style="font-size:14px">Simulador RM — conteúdo educacional para treino de planejamento de ressonância magnética. Não substitui protocolos institucionais, manuais dos fabricantes nem orientação clínica ou de segurança em RM.</p><div style="display:flex;flex-direction:column;align-items:flex-start;gap:4px"><button class="lnk" id="lgPriv" type="button">Política de privacidade</button><button class="lnk" id="lgTerms" type="button">Termos de uso</button><button class="lnk" id="lgSup" type="button">Suporte: '+esc(C.supportEmail||'')+'</button>'+(premium&&mgmtUrl?'<button class="lnk" id="lgMng" type="button">Gerenciar assinatura</button>':'')+'<button class="lnk" id="premRestore" type="button">Restaurar compra</button></div>'+restoreRowHtml()+'<div style="font-size:12px;opacity:.8;margin-top:6px;word-break:break-all">ID de restauração deste navegador: <b>'+esc((function(){try{return localStorage.getItem(KU)||localStorage.getItem(KA)||''}catch(e){return ''}})())+'</b><br>Guarde-o para restaurar a assinatura em outro navegador.</div><div id="premMsg"></div><div style="text-align:center;margin-top:8px"><button class="lnk" id="premClose" type="button">Fechar</button></div></div>';
  var msg=wrap.querySelector('#premMsg');
  wrap.querySelector('#premClose').onclick=close;
  wrap.querySelector('#lgPriv').onclick=function(){ openUrl(C.privacyUrl); };
  wrap.querySelector('#lgTerms').onclick=function(){ openUrl(C.termsUrl); };
  wrap.querySelector('#lgSup').onclick=function(){ openUrl('mailto:'+C.supportEmail); };
  var m=wrap.querySelector('#lgMng'); if(m) m.onclick=manage;
  wireRestore(msg);
}
function showPaywall(reason){
  wrap.style.display='flex';
  wrap.innerHTML='<div id="premBox" role="dialog" aria-modal="true" aria-labelledby="premH"><h2 id="premH">⭐ Simulador RM Premium</h2>'+(reason?'<div class="why">'+esc(reason)+'</div>':'')
  +'<ul><li>Protocolos, bobinas e geometria de 25 regiões anatômicas</li><li>🔬 Lab de Imagem: 109 artefatos e efeitos de formação de imagem</li><li>🎛 Estúdio: editar cortes, reformatar volume, tags DICOM e exportar</li><li>📚 Biblioteca de protocolos GE e referência dos protocolos</li></ul>'
  +'<div id="premPlans"></div><button id="premGo" type="button">Assinar</button><div id="premCtaInfo" style="font-size:14px;color:#dbe6f8;margin-top:8px;text-align:center"></div><div id="premMsg"></div>'
  +'<div style="text-align:center"><button class="lnk" id="premRestore" type="button">Restaurar compra</button> <button class="lnk" id="premClose" type="button">Agora não</button></div>'
  +restoreRowHtml()
  +'<div class="fine">A assinatura é renovada automaticamente ao fim de cada período (mensal ou anual) pelo valor exibido, cobrada pelo meio de pagamento escolhido no checkout. O teste grátis, quando oferecido, vale uma vez por conta e converte-se em assinatura paga se não for cancelado antes do fim do teste. Gerencie ou cancele a qualquer momento pelo botão Gerenciar assinatura (ou fale com o suporte). Conteúdo educacional: não substitui protocolos clínicos nem orientação profissional.<br><button class="lnk" id="premTerms" type="button">Termos de uso</button> · <button class="lnk" id="premPriv" type="button">Política de privacidade</button></div></div>';
  var msg=wrap.querySelector('#premMsg');
  wrap.querySelector('#premClose').onclick=close;
  wrap.querySelector('#premTerms').onclick=function(){ openUrl(C.termsUrl); };
  wrap.querySelector('#premPriv').onclick=function(){ openUrl(C.privacyUrl); };
  wrap.querySelector('#premGo').onclick=function(){
    if(!CONFIGURED){ msg.textContent=UNAVAIL; return; }
    if(LINK){ openUrl(payUrl(selPkg && selPkg.identifier)); waitUntil=Date.now()+20*60000;
      msg.textContent='O pagamento abriu em uma nova aba. Depois de concluir, volte para esta aba: o Premium libera sozinho.';
      clearTimeout(pollT); pollT=setTimeout(pollPay,8000); return; }
    if(!selPkg){ msg.textContent='Plano não carregado. Tente novamente.'; refreshOfferings(); return; }
    if(buying) return; buying=true;
    var go=this, pkg=selPkg;
    go.disabled=true; msg.textContent='Abrindo o checkout…';
    loadSdk().then(function(p){ return p.purchase({ rcPackage: pkg }); })
      .then(function(r){
        var ci=(r && r.customerInfo) || r;
        applyInfo(ci);
        if(premium){ msg.textContent='Pronto! Premium ativo. Obrigado!'; setTimeout(close,900); }
        else { msg.textContent='Compra concluída; aguardando confirmação…'; loadInfo(); }
      })
      .catch(function(e){ msg.textContent = isCancel(e) ? 'Compra cancelada.' : 'Não foi possível concluir a compra.'; })
      .then(function(){ buying=false; paintCta(); });
  };
  wireRestore(msg);
  paintCta();
  refreshOfferings();
}
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init); else init();
})();
