/* acquire.js — Aquisição simulada no próprio console de planejamento do Simulador RM (Nery Solution).
   Botão "▶ Adquirir" na barra da prescrição (rx-bar): usa a prescrição atual do app (plano, cursor, FOV, ângulos,
   cortes, espessura, gap, matriz, TR/TE/TI/flip, NEX, banda, aceleração, B0) e gera uma série nova pela equação de sinal
   sobre os mapas de substância cinzenta/branca do ICBM152. A série entra no armazenamento do app (dicomStore), aparece nos
   seletores de série, na lista de séries e no viewport do plano, com o HUD e as ferramentas do próprio app.
   SNR, tempo e SAR são os do próprio app (snrRelative, scanTimeMin, sarEstimate). Modelo didático: só cérebro. */
(function () {
'use strict';
if (window.SimAcq) return;
var REF_KEY = 'icbm152-t1-axial', SAR_LIM = 3.2;
function G(n) { try { return (0, eval)(n); } catch (e) { return undefined; } }       // lê as variáveis globais do app (let/const de script)
function has(n) { return typeof G(n) !== 'undefined'; }

/* ---------- física ---------- */
var TAB = { csf: [4000, 4200, 2000, 1800, 1.00, 3.0e-3], gm: [950, 1330, 100, 90, 0.80, 0.8e-3], wm: [520, 830, 80, 70, 0.70, 0.7e-3] };  // T1 1,5/3T, T2 1,5/3T, DP, ADC (mm²/s)
var KR2P = 4.7;
function props(B0) { var r = Math.log(B0 / 1.5) / Math.LN2, o = {}; for (var k in TAB) { var v = TAB[k]; o[k] = { T1: v[0] * Math.pow(v[1] / v[0], r), T2: v[2] * Math.pow(v[3] / v[2], r), PD: v[4], ADC: v[5] }; } return o; }
var VASC = /TOF|PC \(|CE-MRA/;
function model(st) {
  var s = st.seq, TR = st.TR, TE = st.TE, TI = st.TI, B0 = st.B0 >= 3 ? 3 : 1.5, al = (st.flip || 90) * Math.PI / 180, app = st.application || '';
  if (VASC.test(s)) return { err: 'A sequência “' + s + '” depende de vasos e fluxo, que o modelo do cérebro não tem. Escolha outra sequência para adquirir.' };
  var ex = Math.exp, f, name;
  var gre = function (q, te) { var E1 = ex(-TR / q.T1); return q.PD * Math.sin(al) * (1 - E1) / (1 - Math.cos(al) * E1) * ex(-te * (1000 / q.T2 + KR2P * B0) / 1000); };
  if (/BRAVO|MP-RAGE/.test(app)) { var ti = TI || 900; f = function (q) { return q.PD * Math.abs(1 - 2 * ex(-ti / q.T1)) * Math.sin(Math.min(al, 0.3)); }; name = 'T1 IR-GRE'; }
  else if (s === 'FIESTA (bSSFP)') { f = function (q) { var k = q.T1 / q.T2; return q.PD * Math.sin(al) / ((k + 1) - (k - 1) * Math.cos(al)); }; name = 'bSSFP'; }
  else if (s === 'DWI EPI' || s === 'DW PROPELLER') { f = function (q) { return q.PD * (1 - ex(-TR / q.T1)) * ex(-TE / q.T2) * ex(-1000 * q.ADC); }; name = 'difusão b1000'; }
  else if (s === 'BOLD EPI' || (G('GRE_LIKE') || []).indexOf(s) >= 0) { f = function (q) { return gre(q, TE); }; name = 'GRE'; }
  else if (/FLAIR|STIR/.test(s) || (has('usesTI') && G('usesTI')())) { f = function (q) { return q.PD * Math.abs(1 - 2 * ex(-TI / q.T1) + ex(-TR / q.T1)) * ex(-TE / q.T2); }; name = 'IR'; }
  else { f = function (q) { return q.PD * (1 - ex(-TR / q.T1)) * ex(-TE / q.T2); }; name = 'SE'; }
  var P = props(B0); return { sc: f(P.csf), sg: f(P.gm), sw: f(P.wm), name: name, P: P };
}

/* ---------- mapas de tecido alinhados ao volume MPR de referência do app ---------- */
var TIS = null;
function tissueFor(refVol) {
  if (TIS && TIS.vol === refVol) return Promise.resolve(TIS);
  if (!window.VolStore) return Promise.reject(new Error('VolStore ausente'));
  return window.VolStore.load('icbm152').then(function (v) {
    var R = refVol.rows, C = refVol.cols, N = refVol.n, RC = R * C;
    if (v.nx !== C || v.ny !== R || v.nz !== N || !refVol.srcIdx) throw new Error('volume de referência diferente do esperado');
    var t1 = v.ch.t1, gm = v.ch.gm, wm = v.ch.wm, thr = (v.meta && v.meta.maskThr) || 12, n = RC * N;
    var Gm = new Float32Array(n), Wm = new Float32Array(n), Cs = new Float32Array(n);
    for (var k = 0; k < N; k++) {
      var s = refVol.srcIdx[k] * RC, d = k * RC;
      for (var i = 0; i < RC; i++) {
        var j = s + i, m = Math.max(0, Math.min(1, (t1[j] - thr * 0.4) / (thr * 2.2))), g = gm[j] / 255, w = wm[j] / 255, sm = g + w;
        if (sm > 1) { g /= sm; w /= sm; sm = 1; } if (sm > m) m = sm;
        Gm[d + i] = g; Wm[d + i] = w; Cs[d + i] = m - sm;
      }
    }
    TIS = { vol: refVol, G: Gm, W: Wm, C: Cs }; return TIS;
  });
}

/* ---------- pós-processamento: matriz (resolução), ruído ---------- */
var seed = 1;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function gauss() { var u = 1 - rnd(), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function bilinear(src, sw, sh, dw, dh) {
  var out = new Float32Array(dw * dh), kx = sw / dw, ky = sh / dh;
  for (var y = 0; y < dh; y++) { var fy = Math.max(0, Math.min(sh - 1, (y + 0.5) * ky - 0.5)), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (var x = 0; x < dw; x++) { var fx = Math.max(0, Math.min(sw - 1, (x + 0.5) * kx - 0.5)), x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
      var a = src[y0 * sw + x0] + (src[y0 * sw + x1] - src[y0 * sw + x0]) * tx, b = src[y1 * sw + x0] + (src[y1 * sw + x1] - src[y1 * sw + x0]) * tx;
      out[y * dw + x] = a + (b - a) * ty; } }
  return out;
}
function finishFrame(fr, M, mf, mp, freqH, sigma) {
  var a = bilinear(fr.arr, fr.cols, fr.rows, M, M);
  if (mf < M || mp < M) {                                    // resolução real = matriz de freq. × fase
    var cw = freqH ? mf : mp, ch = freqH ? mp : mf;
    a = bilinear(bilinear(a, M, M, cw, ch), cw, ch, M, M);
  }
  for (var i = 0; i < a.length; i++) { var re = a[i] + sigma * gauss(), im = sigma * gauss(); a[i] = Math.sqrt(re * re + im * im); }
  return a;
}

/* ---------- aquisição ---------- */
var busy = false, count = 0, ui = {};
function msg(t, bad) { if (!ui.msg) return; ui.msg.textContent = t || ''; ui.msg.style.color = bad ? '#ff9a9a' : ''; }
function locked() { var P = window.Premium; return !!(P && typeof P.isPremium === 'function' && !P.isPremium() && !(window.APP_CONFIG && window.APP_CONFIG.lockAcquire === false)); }
function acquire() {
  if (busy) return;
  if (locked()) { if (window.Premium.openPaywall) window.Premium.openPaywall('A aquisição simulada é exclusiva para assinantes.'); return; }
  var st = G('state'), store = G('dicomStore');
  if (!st || !store) { msg('O console ainda está carregando.', true); return; }
  if (!store[REF_KEY]) { msg('A aquisição simulada usa o volume de crânio: escolha a região Crânio / Encéfalo.', true); return; }
  var md = model(st); if (md.err) { msg(md.err, true); return; }
  var sar = has('sarEstimate') ? G('sarEstimate')() : 0;
  if (sar > SAR_LIM) { msg('Bloqueado: SAR estimado ' + sar.toFixed(2).replace('.', ',') + ' W/kg acima do limite de 3,2 W/kg (cabeça). Aumente o TR ou reduza ETL/cortes/flip.', true); return; }
  var ref = G('getMprVolume')(REF_KEY); if (!ref) { msg('Não foi possível montar o volume de referência.', true); return; }
  busy = true; ui.btn.disabled = true; ui.btn.textContent = '■ Adquirindo…'; msg('');
  var tMin = has('scanTimeMin') ? G('scanTimeMin')() : 1, snr = has('snrRelative') ? G('snrRelative')() : 100;
  var snap = { seq: st.seq, plane: st.scanPlane === 'Obliquo' ? st.obliqueBase + ' oblíquo' : st.scanPlane, TR: st.TR, TE: st.TE, TI: st.TI, flip: st.flip, slice: st.slice, B0: st.B0, mode: st.mode,
    mf: G('matrixVal')(), mp: G('matrixPhaseVal')(), freqH: st.freqDir !== 'V', FOV: st.FOV, NEX: st.NEX, gap: st.gap, step: st.protocolIndex };
  tissueFor(ref).then(function (T) {
    var n = T.G.length, S = new Float32Array(n), mx = 0;
    for (var i = 0; i < n; i++) { var v = T.C[i] * md.sc + T.G[i] * md.sg + T.W[i] * md.sw; S[i] = v; if (v > mx) mx = v; }
    var u8 = new Uint8Array(n), k = 230 / (mx || 1); for (i = 0; i < n; i++) u8[i] = Math.min(255, Math.round(S[i] * k));
    var phys = Object.assign({}, ref, { data: u8, _id: -(++count), wc: 115, ww: 230 });
    var res = G('reformatPrescribedStack')(phys);
    if (!res || !res.frames.length) throw new Error('prescrição sem cortes');
    var M = Math.max(snap.mf, snap.mp), sigma = 3.2 * 100 / Math.max(8, snr);
    seed = (count * 7919 + 17) >>> 0;
    var frames = res.frames, out = [], idx = 0, t0 = performance.now(), dur = Math.min(6000, Math.max(1500, tMin * 60000 / 40));
    return new Promise(function (resolve) {
      (function step() {
        var tEnd = performance.now() + 25;
        while (idx < frames.length && performance.now() < tEnd) { out.push(finishFrame(frames[idx], M, snap.mf, snap.mp, snap.freqH, sigma)); idx++; }
        var el = performance.now() - t0, fr = Math.min(idx / frames.length, el / dur);
        ui.bar.style.width = Math.round(fr * 100) + '%';
        var left = tMin * 60 * (1 - fr); ui.btn.textContent = '■ ' + Math.floor(left / 60) + ':' + String(Math.round(left % 60)).padStart(2, '0');
        if (idx < frames.length || el < dur) { setTimeout(step, 16); return; }
        resolve({ res: res, imgs: out, M: M });
      })();
    });
  }).then(function (r) {
    var res = r.res, M = r.M, ps = snap.FOV / M, plane = res.plane, ax = G('PLANE_AXES')[plane], key = 'acq-' + Date.now();
    var all = []; r.imgs.forEach(function (a) { for (var i = 0; i < a.length; i += 9) all.push(a[i]); }); all.sort(function (a, b) { return a - b; });
    var hi = all[Math.floor(all.length * 0.997)] || 200, tis = all.filter(function (v) { return v > hi * 0.12; }), lo = tis.length > 50 ? tis[Math.floor(tis.length * 0.15)] * 0.7 : 0;   // janela centrada no parênquima
    var vec = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }, rowV = vec[ax.col], colV = vec[ax.row], nrm = vec[ax.stack];
    var cur = G('state').cursor, step = snap.slice + snap.gap, n = r.imgs.length, num = Object.keys(G('dicomStore')).filter(function (k2) { return k2.indexOf('acq-') === 0; }).length + 1;
    var nm = snap.seq.replace(/\s*\(.*\)$/, '');
    var desc = 'Aq. ' + num + ' · ' + nm + ' ' + snap.plane + ' · ' + snap.TR + '/' + snap.TE + (/FLAIR|STIR/.test(snap.seq) ? '/TI ' + snap.TI : '') + ' · ' + snap.B0 + 'T';
    var stackCenter = cur[ax.stack.toLowerCase()];
    var images = r.imgs.map(function (a, k) {
      var loc = stackCenter + (k - (n - 1) / 2) * step;
      var ipp = [0, 0, 0]; ipp[{ X: 0, Y: 1, Z: 2 }[ax.stack]] = loc;
      ipp = [ipp[0] - (rowV[0] + colV[0]) * M / 2 * ps, ipp[1] - (rowV[1] + colV[1]) * M / 2 * ps, ipp[2] - (rowV[2] + colV[2]) * M / 2 * ps];
      return { px: { mode: 'gray', rows: M, cols: M, arr: a, rescaleSlope: 1, rescaleIntercept: 0, wc: (lo + hi) / 2, ww: Math.max(1, hi - lo), invert: false },
        meta: { patient: 'Simulação (ICBM152)', modality: 'MR', instanceNumber: k + 1, sliceLocation: loc, pixelSpacingRow: ps, pixelSpacingCol: ps, iop: rowV.concat(colV), ipp: ipp,
          spacingBetweenSlices: step, TR: snap.TR, TE: snap.TE, TI: snap.TI, flip: snap.flip, thickness: snap.slice, seriesDescription: desc, fileName: key + '_' + (k + 1) } };
    });
    var store = G('dicomStore'); store[key] = { desc: desc, images: images, _sops: new Set(), simulated: true };
    var vp = plane === 'Sagital' ? 'B' : plane === 'Coronal' ? 'C' : 'A', vs = G('vpState'), st = G('state');
    if (st.mprEnabled) { freezeMpr(vp); st.mprEnabled = false; try { G('syncMprUI')(); } catch (e) {} }   // as outras janelas ficam com a mesma imagem que mostravam
    vs[vp].seriesKey = key; vs[vp].idx = Math.floor(n / 2); vs[vp].wlOverride = null;
    if (vp === 'A') try { G('invalidateMprCache')(); } catch (e) {}
    if (snap.step >= 0 && st.protocolSteps[snap.step]) { st.protocolSteps[snap.step].status = 'done'; st.protocolSteps[snap.step].acqKey = key; try { G('renderProtocolList')(); } catch (e) {} }
    try { G('populateSeriesSelects')(); } catch (e) {} try { G('renderSeriesList')(); } catch (e) {} try { G('refreshAll')(); } catch (e) {}
    msg('✓ ' + desc + ' — ' + n + ' imagens no viewport ' + ({ A: 'axial', B: 'sagital', C: 'coronal' })[vp] + (res.truncated ? ' (limite de 60 cortes)' : '') + '.');
  }).catch(function (e) { msg('Não foi possível adquirir: ' + (e && e.message || e), true); })
    .then(function () { busy = false; ui.btn.disabled = false; ui.btn.textContent = btnLabel(); ui.bar.style.width = '0'; });
}
/* Congela o que as janelas B/C mostravam em MPR: vira uma série fixa com os mesmos cortes, na mesma posição.
   Assim a aquisição troca SÓ a janela do plano adquirido; as demais continuam iguais. */
function freezeMpr(target) {
  var vs = G('vpState'), st = G('state'), store = G('dicomStore'), srcKey = vs.A.seriesKey, vol = srcKey && G('getMprVolume')(srcKey);
  if (!vol) return;
  var others = G('otherTwoPlanes')(vol.sourcePlane), PA = G('PLANE_AXES'), geo = G('volGeom')(vol);
  ['B', 'C'].forEach(function (v) {
    if (v === target) return;
    var plane = v === 'B' ? others[0] : others[1], ax = PA[plane].stack, key = 'mprfix-' + srcKey + '-' + plane;
    var len = geo.len[ax], sp = geo.sp[ax], cur = st.cursor[ax.toLowerCase()], best = 0, bd = 1e9, imgs = [];
    for (var i = 0; i < len; i++) {
      var mm = (i - (len - 1) / 2) * sp, fr = G('reconstructPlane')(vol, plane, mm), ps = fr.pixelSpacingMm || sp;
      if (Math.abs(mm - cur) < bd) { bd = Math.abs(mm - cur); best = i; }
      imgs.push({ px: fr, meta: { patient: 'Referência', modality: 'MR', instanceNumber: i + 1, sliceLocation: mm, pixelSpacingRow: ps, pixelSpacingCol: ps, thickness: sp, spacingBetweenSlices: sp, fileName: key + '_' + (i + 1) } });
    }
    if (!store[key]) store[key] = { desc: (store[srcKey] ? store[srcKey].desc : 'Referência') + ' · ' + plane.toLowerCase() + ' (MPR fixo)', images: imgs, _sops: new Set() };
    vs[v].seriesKey = key; vs[v].idx = best;
  });
}
function btnLabel() { return (locked() ? '🔒 ' : '▶ ') + 'Adquirir'; }

/* ---------- interface: botão na barra da prescrição, no estilo do app ---------- */
function mount() {
  var bar = document.querySelector('.rx-bar'); if (!bar || document.getElementById('acqBtn')) return;
  var css = document.createElement('style');
  css.textContent = '.rx-bar .acq-wrap{display:flex;align-items:center;gap:8px;margin-left:auto}' +
    '#acqBtn{font-family:var(--mono);font-weight:700;letter-spacing:.5px;min-width:118px}' +
    '#acqBtn:disabled{opacity:.85;cursor:progress}' +
    '.rx-bar .acq-prog{position:absolute;left:0;bottom:0;height:2px;width:0;background:var(--cyan,#3fe0d0);box-shadow:0 0 8px var(--cyan,#3fe0d0);transition:width .1s linear}' +
    '.acq-msg{font-size:12px;margin:-4px 0 6px;color:var(--text-mute,#93aecf);min-height:0}';
  document.head.appendChild(css);
  var w = document.createElement('div'); w.className = 'acq-wrap';
  var b = document.createElement('button'); b.className = 'btn'; b.id = 'acqBtn'; b.type = 'button'; b.textContent = btnLabel();
  b.title = 'Adquire a sequência com a prescrição e os parâmetros atuais. As imagens são simuladas sobre o modelo do cérebro (ICBM152) e entram como uma série nova, no viewport do plano.';
  b.onclick = acquire;
  var t = bar.querySelector('.rx-time'); bar.insertBefore(w, t); w.appendChild(t); w.insertBefore(b, t);
  if (getComputedStyle(bar).position === 'static') bar.style.position = 'relative';
  var pr = document.createElement('div'); pr.className = 'acq-prog'; bar.appendChild(pr);
  var m = document.createElement('div'); m.className = 'acq-msg'; m.setAttribute('role', 'status'); bar.parentNode.insertBefore(m, bar.nextSibling);
  ui = { btn: b, bar: pr, msg: m };
  setInterval(function () { if (!busy) { var l = btnLabel(); if (b.textContent !== l) b.textContent = l; } }, 1500);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
window.SimAcq = { acquire: acquire, _model: model };
})();
