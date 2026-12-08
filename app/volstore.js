/* volstore.js — carregador sob demanda de volumes SRV1 (Simulador RM 1.1.0, www-vol). Base: exp/proto/volstore.js + peek/isResident/pinned.
   Sem dependências. Browser/WebView (window.VolStore) e Node >= 18 (module.exports). Requer fetch + DecompressionStream('gzip'). */
(function (root) {
  'use strict';
  var cfg = { base: 'vol/', manifest: 'manifest.json', maxResident: 2, fetchTimeoutMs: 20000 };
  var manifest = null, resident = new Map() /* id -> Volume (ordem = LRU) */, inflight = new Map(), stats = { loads: 0, hits: 0, lastMs: 0, residentBytes: 0 };

  function init(o) { Object.assign(cfg, o || {}); return cfg; }   // maxResident=2: volume da região + ICBM152 do Laboratório (≤ 8 MB cada)
  async function getManifest(signal) {
    if (manifest) return manifest;
    var r = await fetch(cfg.base + cfg.manifest, { signal: signal }); if (!r.ok) throw new Error('manifest HTTP ' + r.status);
    manifest = await r.json(); return manifest;
  }
  /* região -> id de volume. manifest.regions = {cranio:'icbm152', joelho:'knee-oai', ...}; sem entrada => manifest.fallback ou null (app usa fantasma sintético) */
  async function volumeIdForRegion(regionId) { var m = await getManifest(); return (m.regions && m.regions[regionId]) || m.fallback || null; }

  async function inflateInto(bytes, dest) {                 // gzip -> dest (sem cópia intermediária grande)
    if (typeof DecompressionStream === 'undefined') throw new Error('este navegador não tem DecompressionStream (gzip)');
    var rd = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(), off = 0;
    for (;;) { var s = await rd.read(); if (s.done) break; if (off + s.value.length > dest.length) throw new Error('payload maior que o esperado'); dest.set(s.value, off); off += s.value.length; }
    if (off !== dest.length) throw new Error('payload menor que o esperado (' + off + '/' + dest.length + ')');
  }
  function unfilterMED(d, nx, ny, nz) {                     // inverso do MED em cada fatia; d é in-place
    for (var z = 0; z < nz; z++) { var o = z * nx * ny;
      for (var y = 0; y < ny; y++) { var r = o + y * nx, u = r - nx;
        for (var x = 0; x < nx; x++) {
          var A = x ? d[r + x - 1] : 0, B = y ? d[u + x] : 0, C = (x && y) ? d[u + x - 1] : 0, P;
          if (C >= (A > B ? A : B)) P = A < B ? A : B; else if (C <= (A < B ? A : B)) P = A > B ? A : B; else P = A + B - C;
          d[r + x] = (d[r + x] + P) & 255; } } }
  }
  function parse(buf) {
    var dv = new DataView(buf), u8 = new Uint8Array(buf);
    if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== 'SRV1') throw new Error('arquivo não é SRV1');
    var ver = dv.getUint16(4, true); if (ver !== 1) throw new Error('versão SRV não suportada: ' + ver);
    var h = { flags: dv.getUint16(6, true), nx: dv.getUint16(8, true), ny: dv.getUint16(10, true), nz: dv.getUint16(12, true), nch: u8[14], codec: u8[15],
      sx: dv.getFloat32(16, true), sy: dv.getFloat32(20, true), sz: dv.getFloat32(24, true) }, ml = dv.getUint32(28, true);
    if (h.codec !== 1) throw new Error('codec não suportado'); if (!h.nx || !h.ny || !h.nz || h.nx * h.ny * h.nz > 64e6) throw new Error('dimensões inválidas');
    h.meta = JSON.parse(new TextDecoder().decode(u8.subarray(32, 32 + ml)));
    var p = 32 + ml, lens = []; for (var i = 0; i < h.nch; i++, p += 4) lens.push(dv.getUint32(p, true));
    h.chunks = []; for (i = 0; i < h.nch; i++) { h.chunks.push(u8.subarray(p, p + lens[i])); p += lens[i]; }
    if (p !== buf.byteLength) throw new Error('arquivo truncado/corrompido (' + p + ' != ' + buf.byteLength + ')');
    return h;
  }
  async function decode(buf) {
    var h = parse(buf), nx = h.nx, ny = h.ny, nz = h.nz, mirror = !!(h.flags & 1), med = !!(h.flags & 2), xs = mirror ? (nx + 1) >> 1 : nx, ch = {}, bytes = 0;
    for (var c = 0; c < h.nch; c++) {
      var half = new Uint8Array(xs * ny * nz); await inflateInto(h.chunks[c], half); if (med) unfilterMED(half, xs, ny, nz);
      var full = half;
      if (mirror) { full = new Uint8Array(nx * ny * nz);
        for (var r = 0, n = ny * nz; r < n; r++) { var s = r * xs, d = r * nx; for (var x = 0; x < xs; x++) { var v = half[s + x]; full[d + x] = v; full[d + nx - 1 - x] = v; } } }
      ch[h.meta.channels[c].name] = full; bytes += full.length;
    }
    return { id: h.meta.id, meta: h.meta, nx: nx, ny: ny, nz: nz, sx: h.sx, sy: h.sy, sz: h.sz, ch: ch, bytes: bytes,
      idx: function (x, y, z) { return x + nx * (y + ny * z); },
      slice: function (name, k) { var n = nx * ny; return ch[name].subarray(k * n, (k + 1) * n); } };   // fatia axial = visão sem cópia
  }
  async function fetchBuf(url, signal) {
    var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, cfg.fetchTimeoutMs);
    if (signal) signal.addEventListener('abort', function () { ac.abort(); });
    try { var r = await fetch(url, { signal: ac.signal }); if (!r.ok) throw new Error('HTTP ' + r.status + ' em ' + url); return await r.arrayBuffer(); } finally { clearTimeout(t); }
  }
  function evictTo(n) { var it = Array.from(resident.keys()); while (resident.size > n && it.length) { var k = it.shift(), v = resident.get(k); v.ch = null; resident.delete(k); }   // mais antigo primeiro
    stats.residentBytes = 0; resident.forEach(function (v) { stats.residentBytes += v.bytes; }); }
  async function load(id, o) {
    o = o || {}; if (resident.has(id)) { var v = resident.get(id); resident.delete(id); resident.set(id, v); stats.hits++; return v; }
    if (inflight.has(id)) return inflight.get(id);                       // deduplica cliques repetidos
    var p = (async function () {
      var t0 = Date.now(), m = await getManifest(o.signal), e = (m.volumes || {})[id]; if (!e) throw new Error('volume desconhecido: ' + id);
      var buf = await fetchBuf(cfg.base + e.file, o.signal); if (o.onProgress) o.onProgress(0.5);
      if (e.bytes && buf.byteLength !== e.bytes) throw new Error('tamanho inesperado de ' + e.file);
      evictTo(cfg.maxResident - 1);                                      // libera ANTES de decodificar o novo (pico = 1 volume + 1 compactado)
      var vol = await decode(buf); buf = null; vol.entry = e; ['lab', 'credit', 'creditShort', 'license', 'url', 'short', 'patient', 'label', 'contrast', 'seriesKey', 'fileTag'].forEach(function (k) { if (e[k] != null) vol.meta[k] = e[k]; }); resident.set(id, vol); evictTo(cfg.maxResident); stats.loads++; stats.lastMs = Date.now() - t0; if (o.onProgress) o.onProgress(1); return vol;
    })();
    inflight.set(id, p); try { return await p; } finally { inflight.delete(id); }
  }
  function release(id) { var v = resident.get(id); if (v) { v.ch = null; resident.delete(id); stats.residentBytes = 0; resident.forEach(function (w) { stats.residentBytes += w.bytes; }); } }
  function peek(id) { var v = resident.get(id); return v && v.ch ? v : null; }   // só se residente, sem tocar no LRU
  function isResident(id) { return !!peek(id); }
  function releaseAll() { Array.from(resident.keys()).forEach(release); }
  /* adaptador: série no formato do dicomStore do app (px/meta por corte, axial, arr = visão sem cópia do canal 'image') */
  function asDicomSeries(vol, label) {
    var img = vol.meta.channels.filter(function (c) { return c.role === 'image'; })[0].name, sp = vol.sx, images = [], wc = (vol.meta.wcww && vol.meta.wcww[0]) || 64, ww = (vol.meta.wcww && vol.meta.wcww[1]) || 128;
    for (var k = 0; k < vol.nz; k++) images.push({ px: { mode: 'gray', rows: vol.ny, cols: vol.nx, arr: vol.slice(img, k), rescaleSlope: 1, rescaleIntercept: 0, wc: wc, ww: ww, invert: false },
      meta: { patient: vol.meta.label, modality: 'MR', instanceNumber: k + 1, sliceLocation: (k - (vol.nz - 1) / 2) * vol.sz, pixelSpacingRow: vol.sy, pixelSpacingCol: vol.sx,
        iop: vol.meta.iop, ipp: [-((vol.nx - 1) / 2) * vol.sx, -((vol.ny - 1) / 2) * vol.sy, (k - (vol.nz - 1) / 2) * vol.sz], spacingBetweenSlices: vol.sz, TR: null, TE: null, thickness: vol.sz, fileName: vol.id + '_' + (k + 1) } });
    return { desc: label || vol.meta.label, images: images, _sops: new Set() };
  }
  var api = { init: init, getManifest: getManifest, volumeIdForRegion: volumeIdForRegion, load: load, release: release, peek: peek, isResident: isResident, releaseAll: releaseAll, asDicomSeries: asDicomSeries, stats: function () { return Object.assign({ resident: Array.from(resident.keys()) }, stats); }, _decode: decode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VolStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
