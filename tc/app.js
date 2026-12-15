/* app.js - Simulador TC: interface, topograma, janelas de aquisição e aquisição simulada.
 * JavaScript puro (ES2017), sem dependências. Depende de window.SimTC (sim.js) e,
 * opcionalmente, de window.Premium (premium-web.js) e window.APP_CONFIG (app-config.js).
 */
(function () {
  'use strict';

  // Constante didática: 1 px do topograma (scout) equivale a cerca de 0,8 mm.
  var ESCALA_MM = 0.8;
  // mm por pixel do topograma, estimado por região (altura real aproximada da área do topograma ÷ altura em px).
  var ESCALA_REGIAO = { cranio: 0.41, face: 0.45, pescoco: 0.6, cervical: 0.3, ombro: 0.75, toracica: 0.85, tap: 0.8, lombar: 0.56, punho: 0.34, joelho: 0.67, pe: 0.78, corpo: 3.5 };
  // Dois topogramas reais por região: painel 1 = AP, painel 2 = PERFIL (imagens reais do Posicionamento em TC,
  // SCOUT_IMG; não são necessariamente do mesmo paciente). Alinhamento por pontos anatômicos conferido à mão:
  // y_vista = a·y + b, em relação à imagem principal da região. cx = centro do corpo em px; mm = mm/px.
  // file null = usa a própria imagem principal da região (r.scout.file), com a = 1, b = 0.
  var TOPOS = {
    cranio:   { ap: { file: 'data/face/scout.jpg', a: 0.917, b: 36.3, cx: 300, mm: 0.45 },
                lat: { file: null, mm: 0.41 } },
    face:     { ap: { file: null, mm: 0.45 },
                lat: { file: 'data/cranio/scout.jpg', a: 1.0905, b: -39.6, cx: 270, mm: 0.41 } },
    pescoco:  { ap: { file: 'data/topo2/cabeca_pescoco_ap.jpg', a: 0.744, b: 73.4, cx: 250, mm: 0.8 },
                lat: { file: 'data/topo2/pescoco_lat.jpg', a: 0.65, b: 57, cx: 390, mm: 0.92 } },
    cervical: { ap: { file: 'data/topo2/cabeca_pescoco_ap.jpg', a: 0.303, b: 173.8, cx: 250, mm: 1.0 },
                lat: { file: 'data/topo2/pescoco_lat.jpg', a: 0.2647, b: 144.7, cx: 390, mm: 1.13 } },
    ombro:    { ap: { file: null, mm: 0.75 },
                lat: { file: 'data/topo2/pescoco_lat.jpg', a: 1.0, b: 141, cx: 300, mm: 0.75 } },
    toracica: { ap: { file: 'data/topo2/torax_ap.jpg', a: 1.446, b: 122.8, cx: 297, mm: 0.59 },
                lat: { file: 'data/topo2/tronco_lat.jpg', a: 2.035, b: 180.6, cx: 300, mm: 0.42 } },
    tap:      { ap: { file: null, mm: 0.8 },
                lat: { file: 'data/topo2/corpo_lat.jpg', a: 1.026, b: 117, cx: 275, mm: 0.78 } },
    lombar:   { ap: { file: 'data/topo2/abdome_ap.jpg', a: 0.946, b: 334, cx: 300, mm: 0.59 },
                lat: { file: 'data/topo2/lombar_lat.jpg', a: 1.241, b: 202.8, cx: 300, mm: 0.45 } },
    punho:    { ap: { file: null, mm: 0.34 },
                lat: { file: 'data/topo2/punho_lat.jpg', a: 1.394, b: 318, cx: 200, mm: 0.244 } },
    joelho:   { ap: { file: 'data/topo2/joelho_ap.jpg', a: 1.28, b: 64, cx: 175, mm: 0.52 },
                lat: { file: 'data/topo2/joelho_lat.jpg', a: 1.146, b: 8.6, cx: 280, mm: 0.585 } },
    pe:       { ap: { file: 'data/topo2/pe_ap.jpg', a: 0.75, b: 216, cx: 300, mm: 1.04 },
                lat: { file: 'data/topo2/pe_lat.jpg', a: 0.656, b: 420.8, cx: 230, mm: 1.19 } },
    corpo:    { ap: { file: 'data/tap/scout.jpg', a: 5.02, b: -388, cx: 300, mm: 0.70 },
                lat: { file: 'data/topo2/corpo_lat.jpg', a: 5.15, b: -281, cx: 275, mm: 0.68 } }
  };
  // Tolerância de toque/clique para pegar as linhas da faixa, em pixels de tela.
  var ALCA_TELA = 10;
  // Regiões de cabeça (cabeca = true e protocolo de referência de cabeça).
  var CABECA = { cranio: true, face: true, pescoco: true, cervical: true };
  // Janela de visualização inicial da região (chave de WINDOWS).
  var JANELA_REGIAO = { cranio: 'cerebro', pescoco: 'cerebro', face: 'osso', cervical: 'osso' };
  // SUPOSIÇÃO: janela original das imagens reais (8 bits já janeladas), por região.
  // Crânio: janela de encéfalo [40,80]. Face e coluna cervical: janela de osso [500,2000].
  // As demais regiões usam o padrão [40,400] do sim.js.
  var JANELA_ORIGEM = { cranio: [40, 80], face: [500, 2000], cervical: [500, 2000] };
  var OPCOES = {
    kv: [80, 100, 120, 140],
    colimacao: [10, 20, 40, 80],
    rotacao: [0.33, 0.5, 0.75, 1],
    espessura: [0.625, 1.25, 2.5, 5, 10]
  };
  var LIMITES = {
    mas: { min: 20, max: 600, casas: 0 },
    pitch: { min: 0.5, max: 1.5, casas: 2 },
    fov: { min: 150, max: 500, casas: 0 },
    gantry: { min: -30, max: 30, casas: 0 }
  };
  // Máximo de linhas de corte desenhadas no topograma (para janelas muito finas).
  var MAX_LINHAS = 400;

  function $(id) { return document.getElementById(id); }
  function clamp(x, a, b) { return Math.min(b, Math.max(a, x)); }
  function arred(x, casas) { var f = Math.pow(10, casas); return Math.round(x * f) / f; }
  function ptNum(x, casas) { return x.toFixed(casas).replace('.', ','); }
  function espLabel(x) { return String(x).replace('.', ',') + ' mm'; }
  function rotulo(chave) {
    var s = String(chave).replace(/_/g, ' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function nomeKernel(k) { return SimTC.KERNELS[k] ? SimTC.KERNELS[k].nome : k; }
  function nomeJanela(k) { return k === 'original' ? 'Original (como na imagem real)' : (SimTC.WINDOWS[k] ? SimTC.WINDOWS[k].nome : k); }

  if (!window.SimTC) {
    document.addEventListener('DOMContentLoaded', function () {
      setMsg('Física (sim.js) não carregou; a aquisição está indisponível.', 'bad');
    });
    return;
  }
  var SimTC = window.SimTC;

  // ---------------------------------------------------------------------------
  // Estado
  // ---------------------------------------------------------------------------
  var S = {
    catalogo: null,
    regiao: null,          // região atual (objeto do catálogo)
    exame: null,           // chave de exams, ou null
    fase: 0,               // índice da fase
    p: { kv: 120, mas: 200, modulacao: false, pitch: 1, colimacao: 40, rotacao: 0.5,
         espessura: 5, kernel: 'padrao', cabeca: false, porte: 'medio' },
    fov: 350,              // mm
    gantry: 0,             // graus
    faixa: { y0: 0, y1: 0 }, // início e fim da varredura, em pixels do topograma
    scout: null,           // Image do topograma carregado
    scoutId: null,         // id da região a que o topograma carregado pertence
    topoAP: null,          // Image do topograma AP (painel 1) da região atual, ou null
    topoLat: null,         // Image do topograma PERFIL (painel 2) da região atual, ou null
    series: [],            // séries adquiridas na sessão
    seq: 0,                // contador de aquisições
    v2: { serie: null, corte: 0, janela: 'partesMoles' },  // janela AQUISIÇÃO
    v3: { serie: null, janela: 'partesMoles' },            // janela COMPARAÇÃO
    janelaRegiao: 'partesMoles',
    adquirindo: false,
    cache: {},
    drag: null,            // arraste da faixa no topograma
    dragAq: null           // arraste vertical da janela de aquisição
  };

  // ---------------------------------------------------------------------------
  // Utilitários de estado, Premium e imagens
  // ---------------------------------------------------------------------------

  function setMsg(txt, tipo) {
    var el = $('fxgMsg');
    el.textContent = txt || '';
    el.className = 'fxg-v' + (tipo ? ' ' + tipo : '');
  }

  function setEstado(txt, ocupado) {
    $('fxgState').textContent = txt;
    document.body.classList.toggle('fx-scanning', !!ocupado);
  }

  function travada(id) {
    try {
      return !!(window.Premium && typeof window.Premium.isLockedRegion === 'function' &&
        window.Premium.isLockedRegion(id));
    } catch (e) { return false; }
  }

  function paywall(motivo) {
    if (window.Premium && typeof window.Premium.openPaywall === 'function') {
      window.Premium.openPaywall(motivo);
    } else {
      setMsg(motivo, 'warn');
    }
  }

  function aquisicaoBloqueada() {
    var cfg = window.APP_CONFIG || {};
    if (!window.Premium || typeof window.Premium.isPremium !== 'function') return false;
    return !window.Premium.isPremium() && cfg.lockAcquire !== false;
  }

  function carregarImagem(src) {
    if (!S.cache[src]) {
      S.cache[src] = new Promise(function (res, rej) {
        var im = new Image();
        im.onload = function () { res(im); };
        im.onerror = function () {
          delete S.cache[src];
          rej(new Error('imagem não encontrada: ' + src));
        };
        im.src = src;
      });
    }
    return S.cache[src];
  }

  // Converte uma imagem em cinza 0..1 (média dos canais RGB).
  function cinza(img, w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var g = c.getContext('2d');
    g.drawImage(img, 0, 0, w, h);
    var d = g.getImageData(0, 0, w, h).data;
    var out = new Float32Array(w * h);
    for (var i = 0, j = 0; i < out.length; i++, j += 4) {
      out[i] = (d[j] + d[j + 1] + d[j + 2]) / 765;
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Região, exame e fase
  // ---------------------------------------------------------------------------

  function regiaoPorId(id) {
    var rs = S.catalogo ? S.catalogo.regions : [];
    for (var i = 0; i < rs.length; i++) if (rs[i].id === id) return rs[i];
    return null;
  }

  function aplicarPadroes(r) {
    var cab = !!CABECA[r.id];
    S.p.cabeca = cab;
    S.p.kv = 120;
    S.p.mas = cab ? 300 : 200;
    S.p.pitch = cab ? 0.8 : 1;
    S.p.espessura = 5;
    S.p.kernel = cab ? 'mole' : 'padrao';
    S.p.modulacao = false;
    S.p.colimacao = cab ? 20 : 40;
    S.p.rotacao = 0.5;
    S.fov = cab ? 250 : 350;
    S.gantry = 0;
    S.janelaRegiao = 'original';
  }

  function faixaDoExame() {
    var r = S.regiao;
    var h = r.scout.h;
    var v = S.exame && r.exams ? r.exams[S.exame] : null;
    S.faixa = v ? { y0: v[0], y1: v[1] } : { y0: 0, y1: h };
    normalizarFaixa();
  }

  function normalizarFaixa() {
    var h = S.regiao.scout.h;
    var a = clamp(Math.round(S.faixa.y0), 0, h);
    var b = clamp(Math.round(S.faixa.y1), 0, h);
    if (a > b) { var t = a; a = b; b = t; }
    if (b - a < 2) {
      if (b < h) b = a + 2; else a = b - 2;
    }
    S.faixa = { y0: a, y1: b };
  }

  function exameAtual() {
    return S.exame ? rotulo(S.exame) : 'região inteira';
  }

  function escolherRegiao(id, forcar) {
    var r = regiaoPorId(id);
    if (!r) return;
    if (!forcar && travada(id)) {
      paywall('Esta região é exclusiva para assinantes.');
      return;
    }
    S.regiao = r; ESCALA_MM = ESCALA_REGIAO[r.id] || 0.8;
    S.fase = 0;
    aplicarPadroes(r);
    var chaves = Object.keys(r.exams || {});
    S.exame = chaves.length ? chaves[0] : null;
    montarExames(r);
    montarFases(r);
    faixaDoExame();
    renderRegioes();
    // Janelas de aquisição: AQUISIÇÃO recebe a última série da região e COMPARAÇÃO a penúltima
    var daRegiao = S.series.filter(function (s) { return s.regiao === r.id; });
    S.v2.serie = daRegiao.length ? daRegiao[daRegiao.length - 1] : null;
    S.v2.corte = 0;
    S.v3.serie = daRegiao.length > 1 ? daRegiao[daRegiao.length - 2] : null;
    renderSeriesSelect();
    S.scoutId = null;
    S.scout = null;
    S.topoAP = null;
    S.topoLat = null;
    atualizarTudo();
    var t = TOPOS[r.id] || { ap: { file: null }, lat: { file: null } };
    if (t.ap.file) carregarImagem(t.ap.file).then(function (im) { if (S.regiao !== r) return; S.topoAP = im; atualizarTudo(); }).catch(function () {});
    if (t.lat.file) carregarImagem(t.lat.file).then(function (im) { if (S.regiao !== r) return; S.topoLat = im; atualizarTudo(); }).catch(function () {});
    carregarImagem(r.scout.file).then(function (im) {
      if (S.regiao !== r) return; // troca de região enquanto carregava
      S.scout = im;
      S.scoutId = r.id;
      atualizarTudo();
    }).catch(function (err) {
      setMsg('Erro ao carregar o topograma: ' + err.message, 'bad');
    });
  }

  function montarExames(r) {
    var sel = $('selExame');
    sel.innerHTML = '';
    var chaves = Object.keys(r.exams || {});
    if (!chaves.length) {
      addOpcao(sel, '', 'Região inteira (sem exames definidos)');
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    chaves.forEach(function (k) { addOpcao(sel, k, rotulo(k)); });
    sel.value = S.exame;
  }

  function montarFases(r) {
    var multi = r.phases.length > 1;
    $('secFase').hidden = !multi;
    var sel = $('selFase');
    sel.innerHTML = '';
    r.phases.forEach(function (f, i) {
      addOpcao(sel, String(i), f.nome + (f.contrast ? ' · com contraste' : ''));
    });
    sel.value = String(S.fase);
  }

  // ---------------------------------------------------------------------------
  // Lista de regiões (com cadeado Premium)
  // ---------------------------------------------------------------------------

  function renderRegioes() {
    var box = $('regionList');
    box.innerHTML = '';
    if (!S.catalogo) return;
    S.catalogo.regions.forEach(function (r) {
      var bloq = travada(r.id);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'region-btn';
      b.setAttribute('aria-pressed', S.regiao && S.regiao.id === r.id ? 'true' : 'false');
      b.title = bloq ? r.nome + ' (exclusiva para assinantes)' : r.nome;
      var nome = document.createElement('span');
      nome.textContent = (bloq ? '🔒 ' : '') + r.nome;
      var sub = document.createElement('span');
      sub.className = 'sub';
      sub.textContent = r.sub;
      b.appendChild(nome);
      b.appendChild(sub);
      b.addEventListener('click', function () { escolherRegiao(r.id, false); });
      box.appendChild(b);
    });
  }

  // ---------------------------------------------------------------------------
  // Parâmetros e controles
  // ---------------------------------------------------------------------------

  function addOpcao(sel, valor, texto) {
    var o = document.createElement('option');
    o.value = valor;
    o.textContent = texto;
    sel.appendChild(o);
  }

  function preencher(id, pares) {
    var sel = $(id);
    sel.innerHTML = '';
    pares.forEach(function (par) { addOpcao(sel, par[0], par[1]); });
  }

  function montarSeletores() {
    preencher('selKv', OPCOES.kv.map(function (v) { return [String(v), v + ' kV']; }));
    preencher('selColim', OPCOES.colimacao.map(function (v) { return [String(v), v + ' mm']; }));
    preencher('selRot', OPCOES.rotacao.map(function (v) { return [String(v), espLabel(v).replace(' mm', ' s')]; }));
    preencher('selEsp', OPCOES.espessura.map(function (v) { return [String(v), espLabel(v)]; }));
    preencher('selKernel', Object.keys(SimTC.KERNELS).map(function (k) { return [k, nomeKernel(k)]; }));
    if ($('selPorte')) { preencher('selPorte', Object.keys(SimTC.PORTES).map(function (k) { return [k, SimTC.PORTES[k].nome]; })); $('selPorte').value = S.p.porte; }
    var janelas = ['original'].concat(Object.keys(SimTC.WINDOWS)).map(function (k) { return [k, nomeJanela(k)]; });
    preencher('selJanAq', janelas);
    preencher('selJanCmp', janelas);
  }

  function valorAtual(campo) {
    if (campo === 'fov') return S.fov;
    if (campo === 'gantry') return S.gantry;
    return S.p[campo];
  }

  function definir(campo, valor) {
    if (campo === 'fov') S.fov = valor;
    else if (campo === 'gantry') S.gantry = valor;
    else S.p[campo] = valor;
    atualizarTudo();
  }

  // Limita um valor à faixa do campo; devolve null se não for número.
  function limitar(campo, v) {
    var L = LIMITES[campo];
    var x = Number(v);
    if (!isFinite(x)) return null;
    x = clamp(x, L.min, L.max);
    return L.casas ? arred(x, L.casas) : Math.round(x);
  }

  function sincronizarControles() {
    $('selKv').value = String(S.p.kv);
    $('inMas').value = S.p.mas;
    $('selMod').value = S.p.modulacao ? '1' : '0';
    $('inPitch').value = S.p.pitch.toFixed(2);
    $('selColim').value = String(S.p.colimacao);
    $('selRot').value = String(S.p.rotacao);
    $('selEsp').value = String(S.p.espessura);
    $('selKernel').value = S.p.kernel;
    $('inFov').value = S.fov;
    $('inGantry').value = S.gantry;
    $('selJanAq').value = S.v2.janela;
    $('selJanCmp').value = S.v3.janela;
  }

  function paramsAtuais() {
    var f = S.faixa;
    return {
      kv: S.p.kv,
      mas: S.p.mas,
      modulacao: S.p.modulacao,
      pitch: S.p.pitch,
      colimacao: S.p.colimacao,
      rotacao: S.p.rotacao,
      espessura: S.p.espessura,
      kernel: S.p.kernel,
      comprimento: (f.y1 - f.y0) * ESCALA_MM,
      cabeca: !!S.p.cabeca,
      porte: S.p.porte
    };
  }

  function ligarControles() {
    // Botões − e + (steppers)
    document.querySelectorAll('[data-campo][data-delta]').forEach(function (b) {
      b.addEventListener('click', function () {
        var campo = b.getAttribute('data-campo');
        var delta = Number(b.getAttribute('data-delta'));
        var v = limitar(campo, valorAtual(campo) + delta);
        if (v !== null) definir(campo, v);
      });
    });
    // Campos numéricos
    [['inMas', 'mas'], ['inPitch', 'pitch'], ['inFov', 'fov'], ['inGantry', 'gantry']].forEach(function (par) {
      $(par[0]).addEventListener('change', function (ev) {
        var v = limitar(par[1], ev.target.value);
        if (v === null) sincronizarControles(); else definir(par[1], v);
      });
    });
    // Seletores
    [
      ['selKv', 'kv', Number],
      ['selColim', 'colimacao', Number],
      ['selRot', 'rotacao', Number],
      ['selEsp', 'espessura', Number],
      ['selMod', 'modulacao', function (v) { return v === '1'; }],
      ['selKernel', 'kernel', String],
      ['selPorte', 'porte', String]
    ].forEach(function (par) {
      if (!$(par[0])) return;
      $(par[0]).addEventListener('change', function (ev) {
        definir(par[1], par[2](ev.target.value));
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Dose e tempo (ao vivo)
  // ---------------------------------------------------------------------------

  function atualizarDose() {
    var p = paramsAtuais();
    var d = SimTC.dose(p);
    var r = SimTC.ruidoRel(p);
    $('dCtdi').textContent = SimTC.fmt.ctdi(d.ctdi);
    $('dDlp').textContent = SimTC.fmt.dlp(d.dlp);
    $('dTempo').textContent = SimTC.fmt.tempo(d.tempo);
    $('dRot').textContent = d.rotacoes + (d.rotacoes === 1 ? ' rotação' : ' rotações');
    $('dMas').textContent = ptNum(d.masEf, 0) + ' mAs';
    $('dComp').textContent = Math.round(p.comprimento) + ' mm';
    $('dRuido').textContent = ptNum(r, 2) + '×';
    $('dRuidoBar').style.width = clamp((r / 2) * 100, 0, 100) + '%';
    $('fxgKvmas').textContent = p.kv + '/' + p.mas;
    $('fxgCtdi').textContent = SimTC.fmt.ctdi(d.ctdi);
    $('fxgDlp').textContent = SimTC.fmt.dlp(d.dlp);
    if (!S.adquirindo) {
      $('rxTime').textContent = SimTC.fmt.tempo(d.tempo);
      $('fxgTempo').textContent = SimTC.fmt.tempo(d.tempo);
    }
    atualizarExposicao(p);
  }

  // Barra de nível de radiação, dose no paciente e gráfico dose × ruído.
  function atualizarExposicao(p) {
    if (!S.regiao || !SimTC.relatorio || !$('expFill')) return;
    var R = SimTC.relatorio(p, S.regiao.id);
    var escala = Math.max(R.drl * 1.5, R.ctdi * 1.1, 1);
    var pct = function (v) { return clamp(v / escala * 100, 0, 100) + '%'; };
    $('expAtual').style.left = pct(R.ctdi);
    $('expMax').style.left = pct(R.drl);
    $('expMin').style.left = pct(Math.min(R.ctdiMin, R.drl));
    $('expFill').style.width = pct(R.ctdi);
    var nivel = R.ctdi > R.drl ? 'bad' : (R.economia > 0.15 ? 'warn' : 'ok');
    $('expFill').className = 'exp-fill ' + nivel;
    $('expNivel').textContent = nivel === 'bad' ? 'ACIMA DO MÁXIMO' : (nivel === 'warn' ? 'DOSE ALTA PARA O RUÍDO' : 'DOSE ADEQUADA');
    $('expNivel').className = 'exp-tag ' + nivel;
    $('expCtdi').textContent = ptNum(R.ctdi, 1) + ' mGy';
    $('expDrl').textContent = ptNum(R.drl, 1) + ' mGy';
    $('expMinV').textContent = ptNum(R.ctdiMin, 1) + ' mGy';
    $('expTaxa').textContent = ptNum(R.taxa, 1) + ' mGy/s';
    $('expSsde').textContent = ptNum(R.ssde, 1) + ' mGy';
    $('expEf').textContent = ptNum(R.efetiva, R.efetiva < 1 ? 2 : 1) + ' mSv';
    var dica;
    if (R.ctdi > R.drl) dica = 'Dose acima do nível de referência para este porte. Reduza o mAs (ou use modulação) para até ' + Math.round(p.mas * R.drl / R.ctdi) + ' mAs.';
    else if (R.economia > 0.05) dica = 'Dá para usar ' + Math.round(R.masMin) + ' mAs (−' + Math.round(R.economia * 100) + '% de dose) mantendo o ruído em até ' + ptNum(R.ruidoAlvo, 2) + '×.';
    else if (R.economia < -0.05) dica = 'A imagem vai sair granulada (ruído ' + ptNum(R.ruido, 2) + '×). Para ruído ' + ptNum(R.ruidoAlvo, 2) + '× use ~' + Math.round(R.masMin) + ' mAs' + (R.ctdiMin > R.drl ? ' — acima do máximo: prefira aumentar a espessura ou usar kernel mais mole.' : '.');
    else dica = 'Parâmetros no ponto ótimo: menor dose com ruído aceitável.';
    $('expDica').textContent = dica;
    desenharGraficoDose(p, R);
  }

  function desenharGraficoDose(p, R) {
    var c = $('expGraf'); if (!c) return;
    var W = c.clientWidth || 300, H = 150, dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    var g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    var L = 34, B = 22, T = 8, Rr = 8, pw = W - L - Rr, ph = H - T - B;
    var xMax = Math.max(R.drl * 1.5, R.ctdi * 1.2), yMax = 2.5;
    var X = function (v) { return L + v / xMax * pw; }, Y = function (v) { return T + ph - Math.min(v, yMax) / yMax * ph; };
    g.strokeStyle = 'rgba(55,230,255,.25)'; g.lineWidth = 1; g.strokeRect(L, T, pw, ph);
    g.fillStyle = 'rgba(59,224,138,.10)'; g.fillRect(X(Math.min(R.ctdiMin, xMax)), T, Math.max(0, X(Math.min(R.drl, xMax)) - X(Math.min(R.ctdiMin, xMax))), ph);
    g.fillStyle = 'rgba(255,107,107,.10)'; g.fillRect(X(R.drl), T, Math.max(0, L + pw - X(R.drl)), ph);
    // Curva: ruído = ruídoAtual · √(CTDIatual / CTDI)
    g.strokeStyle = '#37e6ff'; g.lineWidth = 2; g.beginPath();
    for (var i = 1; i <= 80; i++) { var v = xMax * i / 80, n = R.ruido * Math.sqrt(R.ctdi / v); if (i === 1) g.moveTo(X(v), Y(n)); else g.lineTo(X(v), Y(n)); }
    g.stroke();
    g.setLineDash([4, 3]); g.lineWidth = 1;
    g.strokeStyle = '#ffb347'; g.beginPath(); g.moveTo(L, Y(R.ruidoAlvo)); g.lineTo(L + pw, Y(R.ruidoAlvo)); g.stroke();
    g.strokeStyle = '#ff6b6b'; g.beginPath(); g.moveTo(X(R.drl), T); g.lineTo(X(R.drl), T + ph); g.stroke();
    g.setLineDash([]);
    var ponto = function (x, y, cor) { g.fillStyle = cor; g.beginPath(); g.arc(x, y, 4.5, 0, 2 * Math.PI); g.fill(); };
    if (R.ctdiMin <= xMax) ponto(X(R.ctdiMin), Y(R.ruidoAlvo), '#3be08a');
    ponto(X(R.ctdi), Y(R.ruido), '#ffffff');
    g.fillStyle = '#b8d2ea'; g.font = '10px monospace';
    g.fillText('ruído', 2, T + 9); g.fillText('2×', 12, Y(2) + 3); g.fillText('1×', 12, Y(1) + 3);
    g.fillText('CTDIvol (mGy) →', L + pw - 92, H - 6); g.fillText('0', L - 3, H - 6); g.fillText(String(Math.round(xMax)), L + pw - 14, T + ph + 11);
    g.fillStyle = '#ff6b6b'; g.fillText('máx', Math.min(X(R.drl) + 3, L + pw - 22), T + 10);
  }


  function atualizarTitulos() {
    var r = S.regiao;
    var exame = r ? exameAtual() : '—';
    $('chipRegiao').textContent = r ? r.nome : '—';
    $('chipExame').textContent = exame;
    $('chipFase').textContent = r && r.phases[S.fase] ? r.phases[S.fase].nome : 'Exame';
    $('rxName').textContent = r ? 'TC HELICOIDAL — ' + r.nome + ' (' + exame + ')' : 'TC HELICOIDAL';
    $('fxgSeries').textContent = String(S.series.length);
  }

  // ---------------------------------------------------------------------------
  // Topograma (janela 1): faixa, cortes planejados e linha do corte atual
  // ---------------------------------------------------------------------------

  // Converte a posição do ponteiro para pixels do topograma (considera object-fit: contain).
  function ponteiro(canvas, ev) {
    var rect = canvas.getBoundingClientRect();
    var w = canvas.width, h = canvas.height;
    var s = Math.min(rect.width / w, rect.height / h);
    var ox = (rect.width - w * s) / 2;
    var oy = (rect.height - h * s) / 2;
    return {
      x: (ev.clientX - rect.left - ox) / s,
      y: (ev.clientY - rect.top - oy) / s,
      escala: 1 / s
    };
  }

  // Modo de arraste sob o ponteiro (em coordenadas da vista), sem considerar a inclinação do gantry.
  function modoEm(q, V) {
    var f = S.faixa, tol = ALCA_TELA * q.escala, y0 = V.a * f.y0 + V.b, y1 = V.a * f.y1 + V.b;
    var dentroX = Math.abs(q.x - V.cx) <= S.fov / V.mm / 2;
    if (dentroX && Math.abs(q.y - y0) <= tol) return 'inicio';
    if (dentroX && Math.abs(q.y - y1) <= tol) return 'fim';
    if (dentroX && q.y > y0 && q.y < y1) return 'mover';
    return null;
  }

  // qual 1 = painel AP, qual 2 = painel PERFIL. Devolve null enquanto a vista não carregou.
  function vistaTopo(qual) {
    var r = S.regiao; if (!r) return null;
    var t = TOPOS[r.id]; if (!t) return null;
    var v = qual === 1 ? t.ap : t.lat;
    if (!v.file) {
      // Usa a própria imagem principal da região
      if (!S.scout || S.scoutId !== r.id) return null;
      return { img: S.scout, w: r.scout.w, h: r.scout.h, a: 1, b: 0, cx: r.scout.w / 2, mm: v.mm };
    }
    var img = qual === 1 ? S.topoAP : S.topoLat;
    if (!img) return null;
    return { img: img, w: img.naturalWidth, h: img.naturalHeight, a: v.a, b: v.b, cx: v.cx, mm: v.mm };
  }
  function desenharTopograma() { desenharVista('vpScout', vistaTopo(1)); desenharVista('vpScout2', vistaTopo(2)); }
  function desenharVista(id, V) {
    var c = $(id); if (!c) return;
    var msg = $(id === 'vpScout' ? 'msgScout1' : 'msgScout2');
    if (!V) {
      var g0 = c.getContext('2d'); g0.clearRect(0, 0, c.width, c.height);
      if (msg) msg.textContent = S.regiao ? 'Carregando topograma…' : '';
      return;
    }
    if (msg) msg.textContent = '';
    var w = V.w, h = V.h;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    var g = c.getContext('2d');
    g.clearRect(0, 0, w, h);
    g.drawImage(V.img, 0, 0, w, h);
    var Y = function (y) { return V.a * y + V.b; };
    var f = S.faixa, y0 = Y(f.y0), y1 = Y(f.y1);
    var cx = V.cx, fovPx = S.fov / V.mm, xL = cx - fovPx / 2, xR = cx + fovPx / 2, ym = (y0 + y1) / 2;
    var lw = Math.max(1, w / 400), lwF = Math.max(2, w / 250);
    g.save();
    g.translate(cx, ym); g.rotate((id === 'vpScout2' ? 1 : 0) * S.gantry * Math.PI / 180); g.translate(-cx, -ym);
    g.fillStyle = 'rgba(255,210,63,0.22)';
    g.fillRect(xL, y0, fovPx, y1 - y0);
    var passo = S.p.espessura / ESCALA_MM;
    var n = Math.max(1, Math.round((f.y1 - f.y0) * ESCALA_MM / S.p.espessura));
    var pulo = Math.max(1, Math.ceil(n / MAX_LINHAS));
    g.strokeStyle = 'rgba(127,209,255,0.55)'; g.lineWidth = lw; g.beginPath();
    for (var k = 0; k < n; k += pulo) { var yy = f.y0 + (k + 0.5) * passo; if (yy > f.y1) break; var yv = Y(yy); g.moveTo(xL, yv); g.lineTo(xR, yv); }
    g.stroke();
    g.strokeStyle = '#ffd23f'; g.lineWidth = lwF; g.beginPath();
    g.moveTo(xL - 8, y0); g.lineTo(xR + 8, y0); g.moveTo(xL - 8, y1); g.lineTo(xR + 8, y1); g.stroke();
    var fs = Math.max(10, Math.round(w / 45));
    g.fillStyle = '#ffd23f'; g.font = 'bold ' + fs + 'px monospace';
    g.textAlign = 'right';
    g.fillText('INÍCIO', xR - 4, y0 + fs + 2); g.fillText('FIM', xR - 4, y1 - 4);
    var sv = S.v2.serie;
    if (sv && sv.regiao === S.regiao.id && sv.imgs[S.v2.corte]) {
      var yc = Y(sv.imgs[S.v2.corte].y);
      g.strokeStyle = '#3fe0d0'; g.lineWidth = lwF; g.beginPath(); g.moveTo(xL - 8, yc); g.lineTo(xR + 8, yc); g.stroke();
    }
    g.restore();
  }

  function atualizarHudScout() {
    var r = S.regiao;
    if (!r) return;
    var comp = (S.faixa.y1 - S.faixa.y0) * ESCALA_MM;
    // Painel 1 (AP) não gira; painel 2 (PERFIL) mostra a inclinação do gantry
    $('hudScoutTL').textContent = 'TOPOGRAMA AP\nGantry 0°';
    $('hudScoutTR').textContent = 'Faixa ' + Math.round(comp) + ' mm';
    $('hudScoutBL').textContent = 'FOV ' + S.fov + ' mm';
    $('hudScout2TL').textContent = 'TOPOGRAMA PERFIL\nGantry ' + S.gantry + '°';
    $('hudScout2TR').textContent = 'Faixa ' + Math.round(comp) + ' mm';
    $('hudScout2BL').textContent = 'FOV ' + S.fov + ' mm';
  }

  // Arraste das linhas e da faixa com mouse e toque, nos dois topogramas
  function ligarTopograma() { ligarVista('vpScout', 1); ligarVista('vpScout2', 2); }
  function ligarVista(id, qual) {
    var c = $(id); if (!c) return;
    var paraY1 = function (V, yv) { return (yv - V.b) / V.a; };
    c.addEventListener('pointerdown', function (ev) {
      var V = vistaTopo(qual); if (!V) return;
      var q = ponteiro(c, ev), modo = modoEm(q, V);
      if (!modo) return;
      S.drag = { modo: modo, grab: paraY1(V, q.y) - S.faixa.y0, qual: qual };
      c.setPointerCapture(ev.pointerId);
      ev.preventDefault();
    });
    c.addEventListener('pointermove', function (ev) {
      var V = vistaTopo(qual); if (!V) return;
      var q = ponteiro(c, ev);
      if (!S.drag || S.drag.qual !== qual) {
        var m = modoEm(q, V);
        c.style.cursor = m === 'mover' ? 'move' : (m ? 'ns-resize' : 'crosshair');
        return;
      }
      var y = paraY1(V, q.y), h = S.regiao.scout.h, f = S.faixa;
      if (S.drag.modo === 'inicio') f.y0 = clamp(y, 0, f.y1 - 2);
      else if (S.drag.modo === 'fim') f.y1 = clamp(y, f.y0 + 2, h);
      else { var len = f.y1 - f.y0, ny = clamp(y - S.drag.grab, 0, h - len); f.y0 = ny; f.y1 = ny + len; }
      atualizarTudo();
    });
    var fim = function (ev) {
      if (!S.drag) return;
      S.drag = null;
      try { c.releasePointerCapture(ev.pointerId); } catch (e) { /* já liberado */ }
      normalizarFaixa();
      atualizarTudo();
    };
    c.addEventListener('pointerup', fim);
    c.addEventListener('pointercancel', fim);
    c.addEventListener('keydown', function (ev) {
      if (!S.regiao) return;
      var delta = ev.key === 'ArrowUp' ? -2 : ev.key === 'ArrowDown' ? 2 : 0;
      if (!delta) return;
      ev.preventDefault();
      var h = S.regiao.scout.h, len = S.faixa.y1 - S.faixa.y0, ny = clamp(S.faixa.y0 + delta, 0, h - len);
      S.faixa = { y0: ny, y1: ny + len };
      atualizarTudo();
    });
  }

  // ---------------------------------------------------------------------------
  // Janelas 2 (AQUISIÇÃO) e 3 (COMPARAÇÃO)
  // ---------------------------------------------------------------------------

  function serieLabel(s) {
    return 'Aq. ' + s.n + ' · ' + s.regiaoNome + ' · ' + s.p.kv + '/' + s.p.mas + ' · ' +
      espLabel(s.p.espessura) + ' · ' + nomeKernel(s.p.kernel);
  }

  function desenharCorte(canvasId, serie, idx, janela) {
    var c = $(canvasId);
    var im = serie.imgs[idx];
    c.width = im.w;
    c.height = im.h;
    var rgba = SimTC.janela(im.arr, im.w, im.h, janela === 'original' ? serie.srcJanela : janela, serie.srcJanela);
    c.getContext('2d').putImageData(new ImageData(rgba, im.w, im.h), 0, 0);
  }

  function limparCanvas(id) {
    var c = $(id);
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
  }

  function legendaCorte(elId, im) {
    var box = $(elId);
    box.innerHTML = '';
    if (!im) return;
    var b = document.createElement('b');
    b.textContent = im.t;
    var s = document.createElement('span');
    s.textContent = ' · ' + im.st;
    box.appendChild(b);
    box.appendChild(s);
    box.title = im.t + ' · ' + im.st;
  }

  function renderAq() {
    var sv = S.v2;
    var msg = $('msgAq');
    if (!sv.serie) {
      limparCanvas('vpAq');
      msg.textContent = 'Nenhuma série adquirida. Ajuste os parâmetros e clique em ▶ Adquirir.';
      msg.hidden = false;
      $('hudAqTL').textContent = 'AQUISIÇÃO';
      $('hudAqTR').textContent = '';
      $('hudAqBL').textContent = '';
      legendaCorte('capAq', null);
      return;
    }
    msg.hidden = true;
    var s = sv.serie, n = s.imgs.length;
    sv.corte = clamp(sv.corte, 0, n - 1);
    var im = s.imgs[sv.corte];
    desenharCorte('vpAq', s, sv.corte, sv.janela);
    legendaCorte('capAq', im);
    $('hudAqTL').textContent = 'AQUISIÇÃO\n' + 'kV ' + s.p.kv + '  mAs ' + s.p.mas + '\n' +
      'Esp. ' + espLabel(s.p.espessura) + '\n' + nomeKernel(s.p.kernel) + '\nJanela ' + nomeJanela(sv.janela);
    $('hudAqTR').textContent = 'Corte ' + (sv.corte + 1) + '/' + n;
    $('hudAqBL').textContent = 'Posição ' + Math.round(im.y * ESCALA_MM) + ' mm';
  }

  function renderCmp() {
    var cv = S.v3;
    var msg = $('msgCmp');
    if (!cv.serie) {
      limparCanvas('vpCmp');
      msg.textContent = 'Adquira duas vezes para comparar';
      msg.hidden = false;
      $('hudCmpTL').textContent = 'COMPARAÇÃO';
      $('hudCmpTR').textContent = '';
      $('hudCmpBL').textContent = '';
      legendaCorte('capCmp', null);
      return;
    }
    msg.hidden = true;
    var s = cv.serie, n = s.imgs.length;
    // Mesmo corte relativo da janela de aquisição
    var n2 = S.v2.serie ? S.v2.serie.imgs.length : 1;
    var rel = n2 > 1 ? S.v2.corte / (n2 - 1) : 0;
    var idx = clamp(Math.round(rel * (n - 1)), 0, n - 1);
    var im = s.imgs[idx];
    desenharCorte('vpCmp', s, idx, cv.janela);
    legendaCorte('capCmp', im);
    $('hudCmpTL').textContent = 'COMPARAÇÃO\n' + 'kV ' + s.p.kv + '  mAs ' + s.p.mas + '\n' +
      'Esp. ' + espLabel(s.p.espessura) + '\n' + nomeKernel(s.p.kernel) + '\nJanela ' + nomeJanela(cv.janela);
    $('hudCmpTR').textContent = 'Corte ' + (idx + 1) + '/' + n;
    $('hudCmpBL').textContent = 'Aq. ' + s.n + ' · corte relativo';
  }

  function atualizarCortes() {
    renderAq();
    renderCmp();
    desenharTopograma();
    atualizarHudScout();
  }

  function renderSeriesSelect() {
    var sel = $('selSerieAq');
    sel.innerHTML = '';
    if (!S.series.length) {
      addOpcao(sel, '', 'Nenhuma série');
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    S.series.forEach(function (s, i) { addOpcao(sel, String(i), serieLabel(s)); });
    sel.value = String(S.series.indexOf(S.v2.serie));
  }

  function irCorte(delta) {
    var sv = S.v2;
    if (!sv.serie) return;
    var n = sv.serie.imgs.length;
    var novo = clamp(sv.corte + delta, 0, n - 1);
    if (novo !== sv.corte) {
      sv.corte = novo;
      atualizarCortes();
    }
  }

  function ligarVisorAq() {
    var v = $('vpAq');
    v.addEventListener('wheel', function (ev) {
      if (!S.v2.serie) return;
      ev.preventDefault();
      irCorte(ev.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    v.addEventListener('pointerdown', function (ev) {
      if (!S.v2.serie) return;
      S.dragAq = { y: ev.clientY, corte: S.v2.corte };
      v.setPointerCapture(ev.pointerId);
    });
    v.addEventListener('pointermove', function (ev) {
      if (!S.dragAq || !S.v2.serie) return;
      var dy = ev.clientY - S.dragAq.y;
      var n = S.v2.serie.imgs.length;
      var novo = clamp(S.dragAq.corte - Math.round(dy / 12), 0, n - 1);
      if (novo !== S.v2.corte) {
        S.v2.corte = novo;
        atualizarCortes();
      }
    });
    var fim = function (ev) {
      if (!S.dragAq) return;
      S.dragAq = null;
      try { v.releasePointerCapture(ev.pointerId); } catch (e) { /* já liberado */ }
    };
    v.addEventListener('pointerup', fim);
    v.addEventListener('pointercancel', fim);
    v.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') { ev.preventDefault(); irCorte(-1); }
      else if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') { ev.preventDefault(); irCorte(1); }
    });
    $('navPrev').addEventListener('click', function () { irCorte(-1); });
    $('navNext').addEventListener('click', function () { irCorte(1); });
    $('selSerieAq').addEventListener('change', function (ev) {
      var s = S.series[Number(ev.target.value)];
      if (!s) return;
      S.v2.serie = s;
      atualizarCortes();
    });
    $('selJanAq').addEventListener('change', function (ev) {
      S.v2.janela = ev.target.value;
      renderAq();
    });
    $('selJanCmp').addEventListener('change', function (ev) {
      S.v3.janela = ev.target.value;
      renderCmp();
    });
  }

  // ---------------------------------------------------------------------------
  // Aquisição simulada
  // ---------------------------------------------------------------------------

  // Processa as imagens uma a uma, cedendo o controle ao navegador entre elas.
  function processarLista(ims, lista, p, seed0) {
    return new Promise(function (res, rej) {
      var out = [], i = 0;
      function passo() {
        if (i >= lista.length) { res(out); return; }
        try {
          var m = lista[i];
          var src = cinza(ims[i], m.w, m.h);
          out.push({
            arr: SimTC.processar(src, m.w, m.h, p, seed0 + i),
            w: m.w, h: m.h, y: m.y, t: m.t, st: m.st
          });
          i++;
          setTimeout(passo, 0);
        } catch (e) { rej(e); }
      }
      passo();
    });
  }

  function adquirir() {
    if (S.adquirindo) return;
    var r = S.regiao;
    if (!r || !S.scout) { setMsg('Aguarde o carregamento do topograma.', 'warn'); return; }
    if (aquisicaoBloqueada()) {
      paywall('A aquisição simulada é exclusiva para assinantes.');
      return;
    }
    var fase = r.phases[S.fase] || r.phases[0];
    var ini = S.faixa.y0, fim = S.faixa.y1;
    var lista = fase.imgs.filter(function (im) { return im.y >= ini && im.y <= fim; })
      .sort(function (a, b) { return a.y - b.y; });
    if (!lista.length) {
      setMsg('Nenhum corte real dentro da faixa — aumente a faixa', 'warn');
      return;
    }

    var p = paramsAtuais();
    var d = SimTC.dose(p);
    // Duração real da animação: entre 1 s e 5 s, proporcional ao tempo de varredura.
    var dur = Math.min(5, Math.max(1, d.tempo / 4)) * 1000;
    var id = S.seq + 1;
    var btn = $('btnAdquirir');
    var prog = $('rxProg');
    var t0 = performance.now();

    S.adquirindo = true;
    btn.disabled = true;
    setEstado('ADQUIRINDO', true);
    setMsg('Adquirindo ' + lista.length + ' cortes…');

    var tick = setInterval(function () {
      var f = clamp((performance.now() - t0) / dur, 0, 1);
      btn.textContent = 'Adquirindo… ' + ptNum(Math.max(0, (dur * (1 - f)) / 1000), 1) + ' s';
      $('rxTime').textContent = SimTC.fmt.tempo(d.tempo * (1 - f));
      prog.style.width = (f * 100) + '%';
    }, 100);

    var espera = new Promise(function (res) { setTimeout(res, dur); });
    var carga = Promise.all(lista.map(function (im) { return carregarImagem(im.file); }));
    var proc = carga.then(function (ims) { return processarLista(ims, lista, p, id * 7919); });

    function encerrar() {
      clearInterval(tick);
      S.adquirindo = false;
      btn.disabled = false;
      btn.textContent = '▶ Adquirir';
      prog.style.width = '0%';
      setEstado('PRONTO', false);
      atualizarDose();
    }

    Promise.all([proc, espera]).then(function (resultado) {
      var imgs = resultado[0];
      var serie = {
        id: id,
        n: id,
        regiao: r.id,
        regiaoNome: r.nome,
        fase: fase.nome,
        contraste: !!fase.contrast,
        exame: S.exame,
        p: { kv: p.kv, mas: p.mas, modulacao: p.modulacao, pitch: p.pitch, colimacao: p.colimacao,
             rotacao: p.rotacao, espessura: p.espessura, kernel: p.kernel,
             comprimento: p.comprimento, cabeca: p.cabeca, porte: p.porte },
        imgs: imgs,
        srcJanela: JANELA_ORIGEM[r.id] || [40, 400],
        janela: 'original'
      };
      S.series.push(serie);
      S.seq = id;
      var anterior = S.v2.serie;
      S.v2 = { serie: serie, corte: Math.floor((imgs.length - 1) / 2), janela: serie.janela };
      S.v3 = { serie: anterior, janela: anterior ? anterior.janela : 'original' };
      encerrar();
      renderSeriesSelect();
      sincronizarControles();
      atualizarTitulos();
      atualizarCortes();
      setMsg('✓ ' + serieLabel(serie) + ' — ' + imgs.length + ' imagens', 'ok');
    }, function (err) {
      encerrar();
      setMsg('Erro na aquisição: ' + err.message, 'bad');
    });
  }

  // ---------------------------------------------------------------------------
  // Atualização geral e inicialização
  // ---------------------------------------------------------------------------

  function atualizarTudo() {
    sincronizarControles();
    atualizarDose();
    atualizarTitulos();
    atualizarCortes();
  }

  function relogio() {
    function tick() {
      $('clock').textContent = new Date().toLocaleTimeString('pt-BR', { hour12: false });
    }
    tick();
    setInterval(tick, 1000);
  }

  function ligarEventos() {
    $('btnAdquirir').addEventListener('click', adquirir);
    $('selExame').addEventListener('change', function (ev) {
      S.exame = ev.target.value || null;
      faixaDoExame();
      atualizarTudo();
    });
    $('selFase').addEventListener('change', function (ev) {
      S.fase = Number(ev.target.value) || 0;
      atualizarTudo();
    });
    ligarControles();
    ligarTopograma();
    ligarVisorAq();
    window.addEventListener('premiumchange', function () {
      renderRegioes();
    });
  }

  function iniciar() {
    montarSeletores();
    ligarEventos();
    relogio();
    S.v2 = { serie: null, corte: 0, janela: 'partesMoles' };
    S.v3 = { serie: null, janela: 'partesMoles' };
    renderSeriesSelect();
    atualizarTudo();
    setEstado('CARREGANDO', false);
    setMsg('Carregando catálogo…');

    fetch('data/catalog.json')
      .then(function (resp) {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
      })
      .then(function (cat) {
        S.catalogo = cat;
        var primeira = cat.regions.filter(function (r) { return !travada(r.id); })[0] || cat.regions[0];
        setEstado('PRONTO', false);
        setMsg('');
        escolherRegiao(primeira.id, true);
      })
      .catch(function (err) {
        setEstado('ERRO', false);
        setMsg('Erro ao carregar os dados: ' + err.message, 'bad');
      });
  }

  iniciar();
})();
