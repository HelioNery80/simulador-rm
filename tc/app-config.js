/* ===== CONFIGURAÇÃO DO APP — Simulador TC (edite antes de publicar) =====
   ATENÇÃO: o projeto de cobrança do Simulador TC ainda NÃO existe no RevenueCat/Paddle.
   Enquanto as chaves e o payLink forem 'REPLACE_*', o app NÃO libera nada premium
   (regra: nunca liberar premium por falha). Substitua pelos valores reais quando criar o projeto. */
window.APP_CONFIG = {
  /* Chaves PÚBLICAS do SDK do RevenueCat (Project settings > API keys). Enquanto forem 'REPLACE_*', o app NÃO libera nada premium. */
  rcKeyAndroid: 'REPLACE_TC_GOOGLE_PUBLIC_SDK_KEY',  // começa com goog_
  rcKeyIos:     'REPLACE_TC_APPLE_PUBLIC_SDK_KEY',   // começa com appl_
  rcKeyWeb:     'REPLACE_TC_WEB_BILLING_KEY',        // Web Billing (navegador/PC); enquanto 'REPLACE*', o Premium web fica indisponível
  entitlement:  'premium',                           // identificador do "Entitlement" no RevenueCat
  trialText:    '7 dias grátis',                     // exibido se a loja não informar o período de teste
  /* Regiões liberadas sem assinatura (ids de REGIONS). As demais exigem assinatura. */
  freeRegions: ['cranio','face','pescoco','cervical','ombro','toracica','tap','lombar','punho','joelho','pe','corpo'],
  lockAcquire: false,  /* liberado até o projeto de cobrança do Simulador TC existir */
  privacyUrl:   '../privacidade.html',
  termsUrl:     '../termos.html',
  refundUrl:    '../reembolso.html',
  supportUrl:   '../suporte.html',
  supportEmail: 'nery.helio@gmail.com',
  /* Web Purchase Link do RevenueCat (pagamento em nova aba). Placeholder até o projeto de cobrança do TC existir. */
  payLink:      'REPLACE_TC_WEB_PURCHASE_LINK'
};
