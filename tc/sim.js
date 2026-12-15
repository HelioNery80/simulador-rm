/*
 * sim.js - Física didática do "Simulador TC" (treinamento em tomografia computadorizada).
 *
 * AVISO: modelo DIDÁTICO e aproximado. Não substitui o cálculo de dose oficial
 * do equipamento (CTDIvol/DLP) nem uma simulação física real de ruído ou de
 * reconstrução. Os números são ilustrativos para treinamento.
 *
 * Uso no navegador: <script src="sim.js"></script>  ->  window.SimTC
 * Uso no Node (testes): const SimTC = require('./sim.js');
 *
 * Código em JavaScript puro (ES2017), sem dependências e sem módulos ES.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Tabelas de configuração
  // ---------------------------------------------------------------------------

  // Kernels de reconstrução (nomes exibidos na interface).
  var KERNELS = {
    mole: { nome: 'Mole (partes moles)' },
    padrao: { nome: 'Padrão' },
    duro: { nome: 'Duro (osso)' },
    pulmao: { nome: 'Pulmão' }
  };

  // Janelas de visualização: c = centro (UH), w = largura (UH).
  var WINDOWS = {
    cerebro: { nome: 'Cérebro', c: 40, w: 80 },
    partesMoles: { nome: 'Partes moles / mediastino', c: 40, w: 400 },
    pulmao: { nome: 'Pulmão', c: -600, w: 1500 },
    osso: { nome: 'Osso', c: 500, w: 2000 }
  };

  // Protocolo de referência das imagens reais (120 kV, pitch 1, sem modulação).
  var REF = {
    cabeca: { kv: 120, mas: 300 },
    corpo: { kv: 120, mas: 200 }
  };

  // Fator de ruído por kernel: kernels "duros" aumentam o ruído aparente.
  var FATOR_KERNEL = { mole: 0.8, padrao: 1, duro: 1.8, pulmao: 1.6 };

  // ---------------------------------------------------------------------------
  // Dose
  // ---------------------------------------------------------------------------

  // mAs efetivo: mAs por rotação dividido pelo pitch.
  // Com modulação de corrente, reduz-se o mAs médio (fator típico 0,75).
  function masEfetivo(p) {
    var m = p.mas / p.pitch;
    if (p.modulacao) m *= 0.75;
    return m;
  }

  // Dose calculada a partir dos parâmetros do exame.
  // CTDIvol (mGy) = k * (kv/120)^2,5 * masEf / 100
  //   k = 17 para cabeça e 7 para corpo (valores típicos por 100 mAs a 120 kV).
  //   A dependência com kV segue uma lei de potência aproximada.
  // DLP (mGy·cm) = CTDIvol * comprimento(cm), ou seja, comprimento(mm)/10.
  // Tempo: a mesa percorre (colimação * pitch) por rotação, então o número de
  // rotações é comprimento / (colimação * pitch). O tempo mínimo é uma rotação.
  function dose(p) {
    var masEf = masEfetivo(p);
    var k = p.cabeca ? 17 : 7;
    var ctdi = k * Math.pow(p.kv / 120, 2.5) * masEf / 100;
    var dlp = ctdi * p.comprimento / 10;

    // Avanço da mesa por rotação (mm).
    var passo = p.colimacao * p.pitch;
    var voltas = p.comprimento / passo;
    var rotacoes = Math.max(1, Math.ceil(voltas));
    var tempo = Math.max(p.rotacao, voltas * p.rotacao);

    return { ctdi: ctdi, dlp: dlp, tempo: tempo, masEf: masEf, rotacoes: rotacoes };
  }

  // ---------------------------------------------------------------------------
  // Ruído relativo
  // ---------------------------------------------------------------------------

  // Ruído relativo às imagens de referência (1 = mesmo ruído).
  // ruido = sqrt(REFmas / masEf) * (120/kv)^1,25 * sqrt(5/espessura) * fatorKernel
  //   - Ruído cai com a raiz do mAs (estatística de fótons).
  //   - Ruído sobe com kV baixo (menos fótons penetram).
  //   - Espessuras finas (< 5 mm) têm mais ruído; espessuras grossas, menos.
  //   - Kernel duro amplifica o ruído; kernel mole o suaviza.
  function ruidoRel(p) {
    var refMas = p.cabeca ? REF.cabeca.mas : REF.corpo.mas;
    var masEf = masEfetivo(p);
    var fator = FATOR_KERNEL[p.kernel] || 1;
    return Math.sqrt(refMas / masEf) *
      Math.pow(120 / p.kv, 1.25) *
      Math.sqrt(5 / p.espessura) *
      fator *
      ((PORTES[p.porte] || PORTES.medio).ruido);
  }

  // ---------------------------------------------------------------------------
  // Utilitários de imagem
  // ---------------------------------------------------------------------------

  // Gerador pseudoaleatório reproduzível (mulberry32). Mesmo seed = mesmo ruído.
  function geradorSeed(seed) {
    var a = (seed | 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Amostra gaussiana padrão (Box-Muller) a partir do gerador.
  function gaussiana(rng) {
    var u1 = Math.max(rng(), 1e-12);
    var u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }

  // Núcleo gaussiano 1D normalizado.
  function nucleoGauss(sigma) {
    var r = Math.max(1, Math.ceil(3 * sigma));
    var k = new Float32Array(2 * r + 1);
    var soma = 0;
    for (var i = -r; i <= r; i++) {
      var v = Math.exp(-(i * i) / (2 * sigma * sigma));
      k[i + r] = v;
      soma += v;
    }
    for (var j = 0; j < k.length; j++) k[j] /= soma;
    return k;
  }

  // Borrão gaussiano separável (horizontal e depois vertical), com borda replicada.
  function borrao(src, w, h, sigma) {
    if (sigma <= 0.01) return Float32Array.from(src);
    var k = nucleoGauss(sigma);
    var r = (k.length - 1) / 2;
    var tmp = new Float32Array(w * h);
    var out = new Float32Array(w * h);
    var x, y, i, acc, xx, yy;

    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        acc = 0;
        for (i = 0; i < k.length; i++) {
          xx = Math.min(w - 1, Math.max(0, x + i - r));
          acc += k[i] * src[y * w + xx];
        }
        tmp[y * w + x] = acc;
      }
    }
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        acc = 0;
        for (i = 0; i < k.length; i++) {
          yy = Math.min(h - 1, Math.max(0, y + i - r));
          acc += k[i] * tmp[yy * w + x];
        }
        out[y * w + x] = acc;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Processamento da imagem
  // ---------------------------------------------------------------------------

  // Aplica ao cinza (0..1) de uma imagem real os efeitos dos parâmetros:
  //  1) Espessura: cortes grossos fazem volume parcial, o que suaviza a imagem.
  //     Acima de 5 mm: sigma = 0,25*(espessura-5), limitado a 1,2 px.
  //     Abaixo ou igual a 5 mm, nada é feito.
  //  2) Kernel: mole suaviza (sigma 0,8); duro e pulmão aplicam nitidez (unsharp
  //     com raio 1, quantidade 0,8 e 0,6); padrão não altera.
  //  3) Ruído: se ruidoRel > 1, soma ruído gaussiano com sigma extra
  //     0,025*sqrt(ruidoRel^2 - 1). Se ruidoRel < 1, suaviza levemente com
  //     sigma 0,6*(1 - ruidoRel), o que representa menos ruído.
  // O resultado é limitado a 0..1.
  function processar(src, w, h, p, seed) {
    var n = w * h;
    var out = Float32Array.from(src.subarray ? src.subarray(0, n) : src);
    var i;

    // 1) Espessura (volume parcial)
    if (p.espessura > 5) {
      var sEsp = Math.min(1.2, 0.25 * (p.espessura - 5));
      out = borrao(out, w, h, sEsp);
    }

    // 2) Kernel de reconstrução
    if (p.kernel === 'mole') {
      out = borrao(out, w, h, 0.8);
    } else if (p.kernel === 'duro' || p.kernel === 'pulmao') {
      // Unsharp mask: original + quantidade * (original - borrão)
      var quantia = p.kernel === 'duro' ? 0.8 : 0.6;
      var suave = borrao(out, w, h, 1.0); // raio 1 px
      for (i = 0; i < n; i++) {
        out[i] = out[i] + quantia * (out[i] - suave[i]);
      }
    }

    // 3) Ruído relativo
    var r = ruidoRel(p);
    if (r > 1) {
      var sExtra = 0.025 * Math.sqrt(r * r - 1);
      var rng = geradorSeed(seed);
      for (i = 0; i < n; i++) {
        out[i] += sExtra * gaussiana(rng);
      }
    } else if (r < 1) {
      out = borrao(out, w, h, 0.6 * (1 - r));
    }

    // Limita a faixa 0..1
    for (i = 0; i < n; i++) {
      if (out[i] < 0) out[i] = 0;
      else if (out[i] > 1) out[i] = 1;
    }
    return out;
  }

  // Converte a janela em um tipo aceito: chave de WINDOWS, [c,w] ou {c,w}.
  function janelaOf(x, padrao) {
    if (typeof x === 'string') return WINDOWS[x] ? [WINDOWS[x].c, WINDOWS[x].w] : padrao;
    if (Array.isArray(x)) return [x[0], x[1]];
    if (x && typeof x.c === 'number' && typeof x.w === 'number') return [x.c, x.w];
    return padrao;
  }

  // Converte o cinza (0..1) em RGBA cinza pronto para ImageData.
  // As imagens reais são JPEG de 8 bits já janeladas. Por isso, o cinza é
  // convertido para UH supondo a janela de origem srcJanela (padrão [40,400]):
  //   UH = c_src + (g - 0.5) * w_src
  // e então a janela alvo é aplicada de forma linear:
  //   g_out = (UH - (c_alvo - w_alvo/2)) / w_alvo
  // Esta conversão é APROXIMADA: a imagem tem só 8 bits e a janela original
  // pode não ser a suposta.
  function janela(arr, w, h, jan, srcJanela) {
    var src = janelaOf(srcJanela, [40, 400]);
    var alvo = janelaOf(jan, [WINDOWS.partesMoles.c, WINDOWS.partesMoles.w]);
    var cs = src[0], ws = src[1];
    var ca = alvo[0], wa = alvo[1];
    var base = ca - wa / 2;
    var out = new Uint8ClampedArray(w * h * 4);
    var n = w * h;

    for (var i = 0; i < n; i++) {
      var uh = cs + (arr[i] - 0.5) * ws;
      var g = (uh - base) / wa;
      if (g < 0) g = 0;
      else if (g > 1) g = 1;
      var v = Math.round(g * 255);
      var o = i * 4;
      out[o] = v;
      out[o + 1] = v;
      out[o + 2] = v;
      out[o + 3] = 255;
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Formatação em pt-BR
  // ---------------------------------------------------------------------------

  // Número com vírgula decimal (ex.: 12,3).
  function numPt(x, casas) {
    return x.toFixed(casas).replace('.', ',');
  }

  // Milhar com ponto (ex.: 1.234), sem casas decimais.
  function milharPt(x) {
    return String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  var fmt = {
    ctdi: function (x) { return numPt(x, 1) + ' mGy'; },
    dlp: function (x) { return milharPt(x) + ' mGy·cm'; },
    tempo: function (s) { return numPt(s, 1) + ' s'; }
  };

  // ---------------------------------------------------------------------------
  // API pública
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Porte do paciente, dose no paciente e níveis de referência (didático)
  // ---------------------------------------------------------------------------

  // Porte do paciente. ssdeCorpo/ssdeCabeca: fator SSDE/CTDIvol (aprox. AAPM 204/293);
  // ruido: fator de ruído pela atenuação do corpo (paciente maior = mais ruído);
  // ef: multiplicador da dose efetiva (crianças são mais radiossensíveis).
  var PORTES = {
    crianca: { nome: 'Criança (~5 anos)', ssdeCorpo: 2.0, ssdeCabeca: 1.3, ruido: 0.6, ef: 2.0, drl: 0.5 },
    pequeno: { nome: 'Adulto pequeno / magro', ssdeCorpo: 1.6, ssdeCabeca: 1.1, ruido: 0.8, ef: 1.0, drl: 0.8 },
    medio: { nome: 'Adulto médio', ssdeCorpo: 1.3, ssdeCabeca: 1.0, ruido: 1.0, ef: 1.0, drl: 1.0 },
    grande: { nome: 'Adulto grande / obeso', ssdeCorpo: 1.05, ssdeCabeca: 0.95, ruido: 1.5, ef: 1.0, drl: 1.4 }
  };

  // Por região: k = fator de dose efetiva (mSv por mGy·cm, ICRP 103, adulto) e
  // drl = CTDIvol de referência (mGy) para adulto médio — valores típicos de níveis
  // de referência diagnóstica, usados aqui só como limite didático de "dose máxima".
  var REGIAO_DOSE = {
    cranio: { k: 0.0021, drl: 60 }, face: { k: 0.0021, drl: 25 }, pescoco: { k: 0.0059, drl: 25 },
    cervical: { k: 0.0059, drl: 25 }, ombro: { k: 0.0059, drl: 15 }, toracica: { k: 0.014, drl: 20 },
    tap: { k: 0.015, drl: 15 }, lombar: { k: 0.015, drl: 25 }, punho: { k: 0.0004, drl: 6 },
    joelho: { k: 0.0004, drl: 8 }, pe: { k: 0.0004, drl: 6 }, corpo: { k: 0.015, drl: 15 }
  };

  // Ruído máximo aceitável (relativo à referência) para cada região: abaixo disso,
  // menos dose ainda dá imagem diagnóstica; acima, a imagem fica granulada demais.
  var RUIDO_ALVO = 1.15;

  // Relatório de dose: emissão (CTDIvol, DLP, taxa), dose no paciente (SSDE,
  // dose efetiva), limite de referência e a menor dose que mantém o ruído alvo.
  function relatorio(p, regiaoId) {
    var po = PORTES[p.porte] || PORTES.medio;
    var rg = REGIAO_DOSE[regiaoId] || { k: 0.015, drl: 15 };
    var d = dose(p);
    var r = ruidoRel(p);
    var ssde = d.ctdi * (p.cabeca ? po.ssdeCabeca : po.ssdeCorpo);
    var efetiva = d.dlp * rg.k * po.ef;
    var drl = rg.drl * po.drl;
    // Ruído ∝ 1/√dose: dose que dá exatamente o ruído alvo.
    var fatorMin = Math.pow(r / RUIDO_ALVO, 2);
    var ctdiMin = d.ctdi * fatorMin;
    var masMin = p.mas * fatorMin;
    return {
      ctdi: d.ctdi, dlp: d.dlp, tempo: d.tempo,
      taxa: d.ctdi / Math.max(d.tempo, 0.001),      // mGy/s de emissão
      ssde: ssde, efetiva: efetiva,
      drl: drl, ruido: r, ruidoAlvo: RUIDO_ALVO,
      ctdiMin: ctdiMin, masMin: masMin,
      economia: 1 - fatorMin                         // fração de dose que dá para poupar (<0: falta dose)
    };
  }

  var SimTC = {
    PORTES: PORTES,
    REGIAO_DOSE: REGIAO_DOSE,
    relatorio: relatorio,
    KERNELS: KERNELS,
    WINDOWS: WINDOWS,
    REF: REF,
    dose: dose,
    ruidoRel: ruidoRel,
    processar: processar,
    janela: janela,
    fmt: fmt
  };

  // Exporta para o navegador (window) e para o Node (module.exports), se existirem.
  if (typeof window !== 'undefined') window.SimTC = SimTC;
  if (typeof module !== 'undefined' && module.exports) module.exports = SimTC;
})();
