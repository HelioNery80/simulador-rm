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
