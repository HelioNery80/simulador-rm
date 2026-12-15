# PROJECT_MAP — simulador-rm (GitHub Pages)

- `index.html`, `style.css` — página inicial do Simulador RM.
- `app/index.html` — app do simulador (console de planejamento de RM).
- `app/app-config.js` — configuração (`window.APP_CONFIG`): chave web do RevenueCat, entitlement, preços, links legais.
- `app/premium-web.js` — assinatura no navegador/PC (RevenueCat Web Billing + Paddle): paywall, compra, restaurar.
- `app/premium.js` — assinatura no Android (Google Play).
- `app/sw.js` — service worker do app (cache deve mudar a cada publicação).
- `app/mobile.js`, `app/mobile.css`, `app/desktop.css` — layout celular/computador.
- `app/acquire.js` — botão "▶ Adquirir" na barra da prescrição: gera série simulada (equação de sinal sobre GM/WM do ICBM152) com a prescrição atual; troca só a janela do plano adquirido (as outras viram "MPR fixo").
- `app/volstore.js`, `app/vol/` — volumes/imagens de RM e importação DICOM.
- `termos.html`, `privacidade.html`, `reembolso.html`, `suporte.html` — páginas legais.
- Pagamento web em nova aba: `payLink` (Web Purchase Link do RevenueCat) em `app/app-config.js`; lógica em `app/premium-web.js`; placeholder = fluxo antigo.

## tc/ — Simulador TC (tomografia)
- `tc/index.html` — página única (CSS do tema do Simulador RM embutido).
- `tc/app.js` — interface: regiões, exame/fase, dois topogramas (AP e PERFIL, tabela TOPOS com alinhamento a·y+b) com a mesma faixa arrastável, janelas Aquisição/Comparação, parâmetros, dose ao vivo, barra de nível de radiação + gráfico dose × ruído, botão Adquirir.
- `tc/sim.js` — física didática (window.SimTC): dose CTDIvol/DLP/tempo, porte do paciente, relatório de exposição (SSDE, dose efetiva, máximo de referência, mínimo útil pelo ruído), ruído relativo, processar (espessura, kernel, ruído), janelas.
- `tc/app-config.js`, `tc/premium-web.js` — Premium (RevenueCat/Paddle; chaves REPLACE_TC_* até criar o projeto de cobrança).
- `tc/sw.js`, `tc/manifest.webmanifest` — PWA.
- `tc/data/catalog.json` + `tc/data/<região>/*.jpg` — imagens reais extraídas do Posicionamento em TC.
- `tc/data/topo2/*.jpg` — topogramas AP/perfil reais do SCOUT_IMG do Posicionamento em TC (não necessariamente do mesmo paciente).
- `tc/tools/extract_tc.py` — reextrai as imagens a partir de posicionamento-rm/tc/index.html.
