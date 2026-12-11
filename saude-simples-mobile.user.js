// ==UserScript==
// @name         Saúde Simples — navegação mobile
// @namespace    otowm.saudesimples
// @version      0.4.5
// @description  Torna o Saúde Simples (layout legado) usável em celular e tablet: menu em gaveta, conteúdo fluido, tabelas com rolagem própria, formulários em coluna única.
// @author       otowm
// @match        *://*.saudesimples.net/*
// @exclude      *://*.saudesimples.net/*painel*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

/*
 * O que quebra no layout legado (Rails + tema Remark + grid 960gs), e a correção:
 *
 *   .main-content { min-width: 960px }              -> min-width: 0
 *   .site-menubar + #layout_new { margin-left:290px} -> 0 (toggleSidebar() grava 290px/75px
 *                                                       inline, então precisa de !important)
 *   .container_12 .grid_N { width: 172px ... }       -> largura automática, uma coluna
 *   .top_search_form { position:absolute; top:150px } -> estático, acima da lista
 *   #selecionar-unidade-saude { width:480px }        -> fluido
 *   .token-input-list { width:400px }                -> fluido
 *   .modal { width:560px; margin-left:-280px }       -> colado nas margens da tela
 *
 * 0.3.0: barra do topo numa linha só em qualquer largura; Tawk escondido pela API
 * (o CSS não vencia o inline !important dele) com "Chat de suporte" na gaveta;
 * fila do Controle de Salas (script do Pedro) em cartões; tabelas do Vue não são
 * mais embrulhadas; o ☰ da barra (que vinha com pointer-events:none inline) passa
 * a abrir a gaveta e o botão flutuante só aparece onde não há esse ☰.
 * 0.3.1: rótulo sempre acima do valor nos cartões (não invade a linha de baixo);
 * "Usar layout de desktop" no fim da gaveta e com confirmação; links da gaveta
 * somem com os ajustes desligados.
 * 0.4.0 (revisão de UX): Cancelar/Desvincular numa faixa afastada do Chamar;
 * cartão compacto (espera e senha em destaque, status em ficha, medicação feita
 * esmaecida); topo do Controle de Salas compacto e busca + Limpar numa linha;
 * gaveta com itens de 48px, tela atual marcada e chat no fim; alvos de 40-44px.
 * 0.4.1: Fila Médica (cabeçalho de ações vazio) reconhecida pelos botões; Chamar,
 * Atender e ⚙ numa linha só, com 44px de altura.
 * 0.4.2: gaveta rola sempre ao arrastar (o PerfectScrollbar do menu cancelava o
 * arrasto dependendo da direção e das categorias abertas).
 * 0.4.3: não entra mais no v3 (v3guaruja: Nuxt com .site-menubar, cabeçalho sumia);
 * busca com ficha (Exame, Procedimento, Medicação) mostra o item escolhido.
 * 0.4.4: o site não abre mais o teclado sozinho (foco por código em campo de texto
 * só depois de tocar nele) — ex.: Procedimento a cada Aplicar medicação.
 * 0.4.5: v3 (v3guaruja) abaixo de 768px: botão do menu volta, brasão sem a campanha
 * por cima do título, notificações/unidade/avatar na barra. Teste: "Controle de Salas/testes" -> node replay.cjs mobile
 * (MOBILE=<este arquivo> SCRIPT=<script do Pedro embrulhado em DOMContentLoaded>).
 *
 * A barra lateral (.site-menubar) é fixa e sempre visível; aqui ela vira gaveta
 * off-canvas com backdrop, acionada pelo botão flutuante e pelos ícones da navbar.
 */

(function () {
  'use strict';

  // ------------------------------------------------------------------ ajustes
  var BREAKPOINT = 900;           // px: acima disso o site já cabe, não mexemos
  var ESCONDER_CHAT = true;       // widget do Tawk.to cobre o rodapé no celular
  // v2: até a 0.3.0 o "desligar" era o 1º item da gaveta e era tocado sem
  // querer; a escolha antiga é descartada uma vez (agora pede confirmação)
  var CHAVE_DESLIGADO = 'ssm:desligado:v2';
  try { localStorage.removeItem('ssm:desligado'); } catch (e) {}

  var html = document.documentElement;
  var ligado = false;             // gaveta/ajustes ativos nesta viewport
  var overlay = null;
  var fab = null;

  function desativadoPeloUsuario() {
    try { return localStorage.getItem(CHAVE_DESLIGADO) === '1'; } catch (e) { return false; }
  }

  function ligarDeVolta(recarregar) {
    try { localStorage.removeItem(CHAVE_DESLIGADO); } catch (e) {}
    if (recarregar) location.reload(); else avaliar();
  }

  function desligar() {
    try { localStorage.setItem(CHAVE_DESLIGADO, '1'); } catch (e) {}
    avaliar();
  }

  // Saída de emergência sem console: abrir qualquer página do sistema com
  // #mobile no fim da URL religa os ajustes.
  if (location.hash === '#mobile' || location.hash === '#ssm') {
    try { localStorage.removeItem(CHAVE_DESLIGADO); } catch (e) {}
  }

  // Atalho para o console do desktop.
  window.ssmMobile = {
    ligar: function () { ligarDeVolta(false); },
    desligar: desligar,
    ativo: function () { return ligado; }
  };

  function telaPequena() {
    return window.matchMedia('(max-width: ' + BREAKPOINT + 'px)').matches;
  }

  // Layout legado: <body class="site-menubar-unfold"> + #layout_new.
  // O v3 (Nuxt/Bootstrap 4) e os painéis de senha não entram aqui.
  function layoutLegado() {
    var b = document.body;
    if (!b) return false;
    // o v3 também usa .site-menubar (CSS do mesmo tema), mas tem cabeçalho próprio
    if (/^v3/i.test(location.hostname) || document.getElementById('__nuxt')) return false;
    return /site-menubar-(un)?fold/.test(b.className) ||
           !!document.querySelector('#layout_new, .site-menubar');
  }

  // --------------------------------------------------------------------- CSS
  // Tudo sob html.ssm + media query: girar o tablet ou desligar o script
  // devolve o layout original sem recarregar.
  var CSS = [
    /* fora do breakpoint (ou em página que não é o layout legado) os controles
       injetados não aparecem */
    /* os links que o script põe na gaveta também: com os ajustes desligados eles
       apareciam soltos na barra lateral do desktop */
    '.ssm-fab, .ssm-overlay, .ssm-desktop { display: none !important; }',
    '@media (max-width: ' + BREAKPOINT + 'px) {',

    /* --- moldura da página ------------------------------------------------ */
    'html.ssm, html.ssm body { max-width: 100% !important; }',
    /* a barra do topo é sticky: rolagens por âncora/scrollIntoView (o script do
       Pedro rola até o paciente chamado) param abaixo dela */
    'html.ssm { scroll-padding-top: 60px !important; }',
    /* no breakpoint mobile o tema faz .navbar-fixed-top voltar a position:static
       com margin-left/right de -20px -> a barra ficava 40px mais larga que a tela
       e o padding-top de 66px do body virava um vão vazio */
    /* abaixo de 768px o tema põe 20px de padding lateral no body: a barra do topo
       ficava solta das bordas e a página perdia 40px de largura */
    'html.ssm body { padding-top: 0 !important; padding-left: 0 !important; padding-right: 0 !important; }',
    'html.ssm #header-bar, html.ssm .site-navbar {',
    '  position: sticky !important; top: 0 !important; left: 0 !important; right: 0 !important;',
    '  width: auto !important; max-width: 100% !important; margin-left: 0 !important;',
    '  margin-right: 0 !important; z-index: 1100 !important; overflow: visible !important; }',
    'html.ssm .main-content { min-width: 0 !important; max-width: 100% !important;',
    '  padding-top: .5rem !important; }',
    'html.ssm .site-menubar + #layout_new, html.ssm #layout_new,',
    'html.ssm .site-menubar + .layout_new + .footer {',
    '  margin-left: 0 !important; margin-right: 0 !important; padding-left: 0 !important; }',
    'html.ssm .page-header, html.ssm .page-content { padding: 10px !important; }',
    'html.ssm .page-header h2, html.ssm .page-title { font-size: 20px !important; line-height: 1.3 !important; }',
    /* a descrição da página ocupa 3-4 linhas no celular e empurra a lista para
       baixo; o título basta */
    'html.ssm .page-header.content-header > span, html.ssm .page-header > .page-description { display: none !important; }',
    'html.ssm .page-header { padding-bottom: 4px !important; }',
    /* Controle de Salas: "Local de atendimento" numa faixa baixa */
    'html.ssm .guiche-container { padding: 8px 10px !important; margin-bottom: 10px !important; }',
    'html.ssm .guiche-row { display: flex !important; align-items: center !important; column-gap: 8px !important;',
    '  row-gap: 2px !important; flex-wrap: wrap !important; }',
    'html.ssm .guiche-row > * { float: none !important; width: auto !important; margin: 0 !important; padding: 0 !important; }',
    /* rótulo em cima; nome da sala e "Sair do local" dividem a linha de baixo */
    'html.ssm .guiche-label-container { flex: 1 1 100% !important; font-size: 12px !important; color: #78838f !important;',
    '  text-align: left !important; }',
    'html.ssm .guiche-label-container label { font-size: 12px !important; margin: 0 !important; }',
    'html.ssm .guiche-nome-container { flex: 1 1 auto !important; min-width: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .guiche-row .guiche-nome-container :is(h1, h2, h3, h4, h5, .guiche-nome) { font-size: 17px !important; line-height: 1.2 !important;',
    '  margin: 0 !important; overflow-wrap: break-word !important; hyphens: manual !important; }',
    'html.ssm .guiche-btn { flex: 0 0 auto !important; min-height: 40px !important; padding: 6px 10px !important;',
    '  font-size: 13px !important; white-space: nowrap !important; }',
    'html.ssm fieldset.guiche-container legend { margin-bottom: 4px !important; }',
    /* busca + Limpar na mesma linha; "Adicionar filtro" do tamanho do texto */
    'html.ssm #layout_new .input-group { display: flex !important; flex-wrap: nowrap !important; }',
    'html.ssm #layout_new .input-group > input.form-control:not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]) {',
    '  flex: 1 1 auto !important; width: 1% !important; min-width: 0 !important; }',
    'html.ssm #layout_new .input-group-append { display: flex !important; flex: 0 0 auto !important; }',
    'html.ssm #layout_new .input-group-append > .btn { margin: 0 !important; }',
    'html.ssm #layout_new .panel.panel-body { padding: 10px !important; margin-bottom: 10px !important; }',
    /* "Adicionar filtro" vira um botão-ícone na mesma linha da busca */
    'html.ssm #layout_new .panel-body:has(#btn_filtro_modal) { display: flex !important; align-items: center !important;',
    '  gap: 8px !important; }',
    'html.ssm #layout_new .panel-body:has(#btn_filtro_modal) > .row { flex: 1 1 auto !important; margin: 0 !important; min-width: 0 !important; }',
    'html.ssm #layout_new .panel-body:has(#btn_filtro_modal) > .row:has(#btn_filtro_modal) { flex: 0 0 auto !important; }',
    'html.ssm #layout_new .panel-body:has(#btn_filtro_modal) > .row > [class*="col"] { padding: 0 !important;',
    '  flex: 1 1 auto !important; max-width: none !important; width: auto !important; }',
    'html.ssm #layout_new #btn_filtro_modal { width: 44px !important; height: 44px !important; min-height: 44px !important;',
    '  display: inline-flex !important; align-items: center !important; justify-content: center !important;',
    '  padding: 0 !important; font-size: 18px !important; }',
    'html.ssm #layout_new #btn_filtro_modal > span { display: none !important; }',

    /* --- navbar ----------------------------------------------------------- */
    'html.ssm .site-navbar { min-height: 0 !important; }',
    'html.ssm .navbar-header { width: auto !important; min-width: 0 !important;',
    '  display: flex !important; align-items: center !important; }',
    'html.ssm .header-logo-prefeitura { display: flex !important; align-items: center !important;',
    '  gap: 4px !important; }',
    'html.ssm .header-main-logo-image { max-height: 34px !important; width: auto !important; }',
    /* faixa de campanha come metade da tela num celular */
    'html.ssm .campanha-container { display: none !important; }',
    'html.ssm .navbar-header .fa-expand { display: none !important; }',
    /* o site mantém os dois ícones (recolher/expandir) e alterna por JS;
       na gaveta só o ☰ faz sentido */
    'html.ssm .navbar-header .fa-chevron-left { display: none !important; }',
    /* o ☰ da barra é o único jeito de abrir o menu: alvo de toque de 44px */
    'html.ssm .navbar-header .fa-bars { display: inline-flex !important; align-items: center !important;',
    '  justify-content: center !important; width: 44px !important; height: 44px !important;',
    '  font-size: 22px !important; padding: 0 !important; margin-right: 2px !important;',
    '  pointer-events: auto !important; cursor: pointer !important; }',
    /* a barra de ferramentas (notificações, unidade, usuário) estourava a largura:
       nome completo do usuário + nome da unidade passavam de 540px */
    'html.ssm .navbar-collapse, html.ssm #site-navbar-collapse {',
    '  padding-left: 0 !important; padding-right: 0 !important; margin-left: 0 !important;',
    '  margin-right: 0 !important; max-width: 100% !important; box-sizing: border-box !important;',
    '  border: 0 !important; box-shadow: none !important; }',
    /* barra inteira numa linha só, em qualquer largura: o logo e os ícones têm
       tamanho fixo e só o nome da unidade encolhe (até 2 linhas, depois "…").
       Com flex-wrap o avatar caía para uma 2ª linha e ficava por cima da página. */
    'html.ssm #header-bar { display: flex !important; flex-wrap: nowrap !important;',
    '  align-items: center !important; height: auto !important; min-height: 52px !important;',
    '  padding: 0 4px !important; box-sizing: border-box !important; }',
    'html.ssm #header-bar > .navbar-header { flex: 0 0 auto !important; float: none !important;',
    '  margin: 0 !important; padding: 0 !important; }',
    'html.ssm #header-bar > .navbar-collapse { display: block !important; flex: 1 1 auto !important;',
    '  min-width: 0 !important; height: auto !important; float: none !important;',
    '  overflow: visible !important; background: transparent !important; }',
    'html.ssm .navbar-toolbar { float: none !important; display: flex !important;',
    '  flex-wrap: nowrap !important; justify-content: flex-end !important; align-items: center !important;',
    '  margin: 0 !important; max-width: 100% !important; min-width: 0 !important; }',
    'html.ssm .navbar-toolbar > li { float: none !important; flex: 0 0 auto !important; }',
    'html.ssm .navbar-toolbar > li > a { padding: 10px 7px !important; line-height: 1 !important; }',
    /* sino, globo e QR: alvo de toque de 40x44 */
    'html.ssm .navbar-toolbar > li:not(.unidade-saude-atual) > a { display: flex !important; align-items: center !important;',
    '  justify-content: center !important; min-width: 38px !important; min-height: 44px !important;',
    '  padding: 0 4px !important; box-sizing: border-box !important; }',
    'html.ssm .navbar-toolbar > li.unidade-saude-atual { flex: 1 1 auto !important; min-width: 0 !important; }',
    'html.ssm .unidade-saude-atual > a { display: -webkit-box !important; -webkit-box-orient: vertical !important;',
    '  -webkit-line-clamp: 2 !important; overflow: hidden !important; white-space: normal !important;',
    '  word-break: break-word !important; max-width: none !important; text-align: right !important;',
    '  font-size: 11px !important; line-height: 1.2 !important; padding: 4px 4px !important; }',
    /* telas bem estreitas (≤ 360px): ícones mais juntos e sem o leitor de QR,
       que continua no menu do site */
    '@media (max-width: 360px) {',
    '  html.ssm .navbar-toolbar > li > a { padding: 10px 5px !important; }',
    '  html.ssm .navbar-toolbar .fa-qrcode { display: none !important; }',
    '  html.ssm .navbar-toolbar > li:has(.fa-qrcode) { display: none !important; }',
    '  html.ssm .header-main-logo-image { max-height: 28px !important; }',
    '}',
    /* esconde o nome do usuário mantendo o avatar como alvo de toque */
    'html.ssm .navbar-avatar { font-size: 0 !important; }',
    'html.ssm .navbar-avatar .avatar img { width: 30px !important; height: 30px !important; }',
    'html.ssm .site-navbar .dropdown-menu { max-width: 94vw !important; }',
    'html.ssm .dropdown-menu-media, html.ssm .dropdown-menu-media .list-group {',
    '  width: auto !important; max-width: 94vw !important; }',

    /* --- barra lateral como gaveta ---------------------------------------- */
    'html.ssm .site-menubar {',
    '  position: fixed !important; top: 0 !important; left: 0 !important; bottom: 0 !important;',
    '  height: 100% !important; width: min(86vw, 300px) !important; max-width: 300px !important;',
    '  z-index: 1300 !important; overflow-y: auto !important; overflow-x: hidden !important;',
    '  -webkit-overflow-scrolling: touch;',
    '  transform: translateX(-102%) !important; transition: transform .22s ease-out !important;',
    '  box-shadow: 0 0 24px rgba(0,0,0,.25) !important; }',
    'html.ssm.ssm-menu-aberto .site-menubar { transform: none !important; }',
    /* perfect-scrollbar trava o toque; quem rola é a própria gaveta */
    'html.ssm .site-menubar-body, html.ssm .site-menubar .scroll-menu {',
    '  height: auto !important; max-height: none !important; overflow: visible !important;',
    '  position: static !important; }',
    'html.ssm .site-menubar .ps__rail-x, html.ssm .site-menubar .ps__rail-y { display: none !important; }',
    'html.ssm .site-menubar-footer { position: static !important; width: auto !important;',
    '  float: none !important; }',
    /* o toggleSidebar() do site esconde os títulos; na gaveta eles voltam */
    'html.ssm .site-menu-title { display: inline-block !important; visibility: visible !important;',
    '  opacity: 1 !important; max-width: none !important; white-space: normal !important; }',
    /* 48px por item (eram 66px: 40 itens davam ~2.800px de gaveta) */
    'html.ssm .site-menu-item { height: auto !important; min-height: 0 !important; padding: 0 !important;',
    '  margin: 0 !important; line-height: 1.3 !important; }',
    'html.ssm .site-menu-item > a { display: flex !important; align-items: center !important; gap: 10px !important;',
    '  min-height: 48px !important; height: auto !important; box-sizing: border-box !important;',
    '  line-height: 1.3 !important; padding-top: 8px !important; padding-bottom: 8px !important;',
    '  white-space: normal !important; }',
    'html.ssm .site-menu-item > a > .site-menu-arrow { margin-left: auto !important; position: static !important; }',
    /* tela atual marcada na gaveta (marcarTelaAtual) */
    'html.ssm .site-menu-item.ssm-atual > a { color: #00838f !important; font-weight: 600 !important;',
    '  background: rgba(0,188,212,.10) !important; box-shadow: inset 4px 0 0 #00bcd4 !important; }',
    'html.ssm .site-menu-item, html.ssm .site-menu-sub .site-menu-item { white-space: normal !important; }',
    'html.ssm .site-menu > .site-menu-item > .site-menu-sub { position: static !important;',
    '  width: auto !important; visibility: visible !important; opacity: 1 !important;',
    '  left: auto !important; }',

    /* --- backdrop e botão flutuante --------------------------------------- */
    'html.ssm .ssm-overlay { position: fixed !important; inset: 0 !important; z-index: 1250 !important;',
    '  display: block !important;',
    '  background: rgba(0,0,0,.45); opacity: 0; pointer-events: none;',
    '  transition: opacity .22s ease-out; }',
    'html.ssm.ssm-menu-aberto .ssm-overlay { opacity: 1; pointer-events: auto; }',
    'html.ssm.ssm-menu-aberto { overflow: hidden !important; }',
    /* o botão aparece com html.ssm (abre a gaveta) e também sem ele quando os
       ajustes estão desligados (aí ele religa) */
    '.ssm-fab { position: fixed !important; left: 12px !important; bottom: 12px !important;',
    '  z-index: 1200 !important; width: 50px; height: 50px; border: 0; border-radius: 50%;',
    '  background: #00bcd4; color: #fff; font-size: 22px; line-height: 50px; padding: 0;',
    '  box-shadow: 0 3px 10px rgba(0,0,0,.3); cursor: pointer; display: block !important; }',
    '.ssm-fab.ssm-fab-off { background: rgba(0,0,0,.45); font-size: 20px; }',
    'html.ssm.ssm-menu-aberto .ssm-fab { display: none !important; }',
    /* a barra do topo é sticky e o ☰ dela já abre a gaveta: o botão flutuante
       só cobria conteúdo (e disputava o canto com o Tawk). Ele fica só onde a
       página não tem esse ☰, e no modo desligado (para religar). */
    'html.ssm.ssm-tem-toggle .ssm-fab:not(.ssm-fab-off) { display: none !important; }',
    'html.ssm .ssm-desktop { display: flex !important; align-items: center; min-height: 48px;',
    '  box-sizing: border-box; padding: 10px 20px; font-size: 14px; color: #455a64;',
    '  text-decoration: none !important; border-top: 1px solid #eee; background: #fafafa; }',
    /* desligar fica no fim da gaveta, discreto: no topo ele era tocado sem querer */
    'html.ssm .ssm-desktop.ssm-desligar { font-size: 12px; color: #9e9e9e; background: transparent;',
    '  border-bottom: 0; border-top: 1px solid #eee; margin-top: 8px; padding-bottom: 24px; }',

    /* --- grid fixo -> uma coluna ------------------------------------------ */
    'html.ssm [class*="container_12"], html.ssm [class*="container_16"] {',
    '  width: auto !important; max-width: 100% !important; }',
    'html.ssm [class^="grid_"], html.ssm [class*=" grid_"] {',
    '  width: auto !important; float: none !important; margin-left: 0 !important;',
    '  margin-right: 0 !important; }',
    'html.ssm .row-fluid [class*="span"], html.ssm .row [class*="span"] {',
    '  width: 100% !important; float: none !important; margin-left: 0 !important; }',
    'html.ssm .two-column .column, html.ssm .two-column .column-content-box,',
    'html.ssm .two-column .column-fixed { width: 100% !important; float: none !important; }',
    'html.ssm .content-box, html.ssm .ui-widget, html.ssm fieldset {',
    '  max-width: 100% !important; box-sizing: border-box !important; }',
    /* fieldset tem min-width: min-content por padrão: o "Chamar próximo" do
       Controle de Salas empurrava o quadro da fila para fora da tela */
    'html.ssm fieldset { min-width: 0 !important; }',
    /* botão "Chamar próximo" da fila de senhas: o site fixa min-width 345px e o
       container em 300px */
    'html.ssm .chamar-proximo-btn { width: 100% !important; max-width: 100% !important;',
    '  min-width: 0 !important; padding: 10px 12px !important; white-space: normal !important;',
    '  box-sizing: border-box !important; }',
    'html.ssm .chamar-proximo-container .chamar-proximo,',
    'html.ssm #proximo-atendimento-container .controles-atendimento { width: auto !important;',
    '  max-width: 100% !important; }',

    /* --- Controle de Salas: fila em cartões ------------------------------- */
    /* A tabela da fila (b-table do Vue, colunas do script do Pedro) tem ~960px.
       Cada linha vira um cartão; o rótulo de cada campo vem do cabeçalho
       (data-ssm-rot, gravado por rotularFila()). Só CSS e atributos: o Vue
       continua dono das linhas.
       html:is(#ssm-alto, .ssm) casa igual a html.ssm, mas pesa como um #id: o
       Bootstrap 4 do site usa "#bootstrap-4 .text-center { ... !important }". */
    'html:is(#ssm-alto, .ssm) .listagem-fila .table-responsive { overflow: visible !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table, html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody {',
    '  display: block !important; width: 100% !important; min-width: 0 !important; border: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > thead { display: none !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr {',
    '  display: flex !important; flex-direction: column !important; width: auto !important;',
    '  height: auto !important; margin: 0 0 12px 0 !important; padding: 6px 10px !important;',
    '  border: 1px solid #dde3ea !important; border-radius: 10px !important;',
    '  box-shadow: 0 1px 3px rgba(15,23,42,.08) !important; overflow: hidden !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-rot] {',
    '  display: block !important; position: relative !important; width: auto !important;',
    '  max-width: none !important; height: auto !important; min-height: 0 !important;',
    '  padding: 7px 0 !important; border: 0 !important; border-top: 1px solid #eef1f4 !important;',
    '  box-shadow: none !important; text-align: left !important; white-space: normal !important;',
    '  box-sizing: border-box !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-rot]::before {',
    /* rótulo sempre em cima do valor: ao lado (absoluto) ele quebrava em 2-3
       linhas e invadia a célula de baixo em telas com colunas de nome longo */
    '  content: attr(data-ssm-rot); display: block; position: static; width: auto;',
    '  margin-bottom: 2px; font-size: 10px; font-weight: 600; color: #78838f;',
    '  text-transform: uppercase; letter-spacing: .02em; line-height: 1.35; text-align: left; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td * { max-width: 100% !important;',
    '  box-sizing: border-box !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-vazio] { display: none !important; }',
    /* o site e o script do Pedro centralizam tudo (text-center, flex center);
       no cartão o conteúdo encosta à esquerda, junto do rótulo */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td > div,',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td > span {',
    '  text-align: left !important; justify-content: flex-start !important;',
    '  align-items: flex-start !important; margin-left: 0 !important; margin-right: 0 !important; }',
    /* faixa do risco: o script do Pedro a desenha na 1ª célula; no cartão ela vai
       para a borda esquerda do cartão inteiro */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.cs-risco-vermelho { border-left: 6px solid #d32f2f !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.cs-risco-laranja { border-left: 6px solid #ef6c00 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.cs-risco-amarelo { border-left: 6px solid #f9a825 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.cs-risco-verde { border-left: 6px solid #2e7d32 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.cs-risco-azul { border-left: 6px solid #1565c0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.cs-risco-sem { border-left: 6px solid #b0b7bf !important; }',
    /* ordem do cartão: quem é, prioridade, o que aplicar, e as ações no fim */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] { order: 1; border-top: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="risco"] { order: 2; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="senha"] { order: 3; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="chegada"] { order: 4; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] { order: 5; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="medicacao"] { order: 6; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="nascimento"] { order: 7; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="medico"] { order: 8; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="outro"] { order: 8; }',
    /* cartão compacto: risco, senha, espera e status numa faixa de "fichas" logo
       abaixo do nome (é o que se lê de relance pra decidir quem chamar);
       nascimento e médico viram uma linha secundária menor */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr { flex-direction: row !important; flex-wrap: wrap !important;',
    '  align-items: flex-start !important; column-gap: 14px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-rot] { flex: 1 1 100% !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] { padding-bottom: 8px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td:is([data-ssm-col="risco"], [data-ssm-col="senha"], [data-ssm-col="chegada"], [data-ssm-col="status"]) {',
    '  flex: 0 1 auto !important; padding: 6px 0 !important; border-top: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td:is([data-ssm-col="risco"], [data-ssm-col="senha"], [data-ssm-col="chegada"], [data-ssm-col="status"])::before,',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td:is([data-ssm-col="nascimento"], [data-ssm-col="medico"], [data-ssm-col="outro"])::before {',
    '  position: static; display: block; width: auto; font-size: 10px; margin-bottom: 2px; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="chegada"] .cs-chegada-data { font-size: 12px !important; color: #78838f !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="medicacao"] { margin-top: 4px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td:is([data-ssm-col="nascimento"], [data-ssm-col="medico"], [data-ssm-col="outro"]) {',
    '  flex: 1 1 40% !important; padding-left: 0 !important; font-size: 13px !important; color: #55606b !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="nascimento"] .cs-idade-box { display: inline !important; margin-left: 6px !important; }',
    /* o fundo de destaque (em atendimento, vermelho, histórico) passa da célula
       para o cartão: com as fichas lado a lado, os vãos ficavam brancos */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-rot] { background: transparent !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr { background: #fff !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.om30-em-atendimento { background: #eef5ff !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.cs-risco-vermelho:not(.om30-em-atendimento) { background: #fdf3f3 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.cs-hist-cancelado { background: #fff7f7 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr.cs-hist-finalizado { background: #f2fbf5 !important; }',
    /* espera é o que decide quem chamar: vira o número grande; a data some */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="chegada"] .cs-chegada-data { display: none !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="chegada"] .om30-tempo-espera strong { font-size: 16px !important;',
    '  font-weight: 700 !important; color: #1f2933 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="chegada"] .om30-espera-topo { font-size: 11px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="senha"] { font-size: 16px !important; font-weight: 700 !important;',
    '  color: #1f2933 !important; }',
    /* status: ficha pequena em vez da pílula azul cheia, que parecia um botão */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] { font-size: 13px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"]:has(.om30-ficha-aberta) { font-size: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] .om30-ficha-aberta { display: inline-flex !important;',
    '  align-items: center !important; gap: 5px !important; width: auto !important; min-height: 0 !important;',
    '  padding: 3px 9px !important; border: 1px solid #bcd3f7 !important; border-radius: 12px !important;',
    '  background: #e8f0fe !important; color: #1d4ed8 !important; box-shadow: none !important;',
    '  font-size: 12px !important; line-height: 1.3 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] .om30-ficha-aberta small { display: none !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] .om30-ficha-aberta, html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] .om30-ficha-aberta * {',
    '  color: #1d4ed8 !important; text-shadow: none !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] .om30-ficha-aberta strong { font-size: 12px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] .om30-atendimento-ponto { position: static !important; transform: none !important;',
    '  flex: 0 0 auto !important; width: 7px !important; height: 7px !important;',
    '  min-width: 0 !important; border: 0 !important; background: #1d4ed8 !important; box-shadow: none !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] .om30-atendimento-texto { display: inline !important; padding: 0 !important; }',
    /* medicação já aplicada ou cancelada: uma linha menor e esmaecida; o que
       falta aplicar continua em destaque */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="medicacao"] :is(.cs-med-feito, .cs-med-cancelado) {',
    '  font-size: 12px !important; opacity: .6 !important; padding-top: 3px !important; padding-bottom: 3px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="medicacao"] :is(.cs-med-feito, .cs-med-cancelado) .cs-via {',
    '  font-size: 10px !important; padding: 0 4px !important; }',
    /* nascimento e médico: uma linha cada, cortada com "…" */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td:is([data-ssm-col="medico"], [data-ssm-col="nascimento"]) {',
    '  white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }',
    /* "Dados do Munícipe" é o caminho para a ficha: alvo de toque de 40px */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] .cs-doc-ver { min-height: 40px !important;',
    '  display: inline-flex !important; align-items: center !important; }',
    /* alergia e "Dados do Munícipe" lado a lado, logo abaixo do nome */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] { display: flex !important; flex-wrap: wrap !important;',
    '  align-items: center !important; column-gap: 10px !important; row-gap: 2px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] > span:first-child { flex: 1 1 100% !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] > :is(.cs-alerg-box, .cs-doc-box) { flex: 0 1 auto !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] .cs-alerg-box > * { min-width: 0 !important; width: auto !important;',
    '  padding: 4px 8px !important; font-size: 12px !important; margin: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] .cs-hist-hora:empty { display: none !important; }',
    /* os botões já dizem o que fazem */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"]::before { display: none !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] { order: 9; }',
    /* nome, medicação e ações ocupam a largura toda, com o rótulo em cima */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"],',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="medicacao"],',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] { padding-left: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="medicacao"]::before,',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"]::before { position: static; display: block;',
    '  width: auto; margin-bottom: 4px; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"]::before { display: none; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] > span:first-child { display: block;',
    '  font-size: 16px; font-weight: 700; color: #1f2933; margin-bottom: 4px; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] .cs-alerg-box,',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="municipe"] .cs-doc-box { display: flex !important;',
    '  justify-content: flex-start !important; margin: 3px 0 0 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="chegada"] .cs-chegada-bloco,',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="chegada"] .om30-tempo-espera { align-items: flex-start !important;',
    '  text-align: left !important; margin: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="status"] > * { margin-left: 0 !important; }',
    /* ações: Chamar/Atender lado a lado, Cancelar/Desvincular abaixo; alvos de 44px */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] { display: flex !important; flex-wrap: wrap !important;',
    '  gap: 8px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"]::before { flex: 0 0 100%; margin-bottom: 0; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > * { flex: 1 1 40% !important; width: auto !important;',
    '  margin: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row { flex: 1 1 100% !important;',
    '  display: flex !important; flex-direction: row !important; gap: 8px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row > a,',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row > button { flex: 1 1 0 !important;',
    '  width: auto !important; height: 44px !important; min-height: 44px !important;',
    '  font-size: 14px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row > :is(.botao-chamar, .botao-atender) { padding-left: 30px !important;',
    '  background-position: 8px center !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row > i { display: none !important; }',
    /* ⚙ (Ausente / Visualizar ficha): quadrado de 44px no fim da linha do Chamar/Atender */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row { flex-wrap: nowrap !important;',
    '  margin: 0 !important; padding: 0 !important; align-items: stretch !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row > a { max-width: none !important;',
    '  margin: 0 !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row > .dropdown-opcoes-atendimento {',
    '  flex: 0 0 44px !important; width: 44px !important; margin: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row > .dropdown-opcoes-atendimento > .btn {',
    '  width: 44px !important; height: 44px !important; min-height: 44px !important; padding: 0 !important;',
    '  display: inline-flex !important; align-items: center !important; justify-content: center !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row > .dropdown-opcoes-atendimento > .btn::after { display: none !important; }',
    /* ações destrutivas numa faixa própria, afastada do Chamar; o Cancelar vai
       para a direita (embaixo do Atender, que só fica ativo depois de chamar),
       longe de onde o polegar escorrega depois de tocar em Chamar */
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > div:not(.row) {',
    '  display: flex !important; border: 0 !important; margin-top: 10px !important; padding: 0 !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .row { order: 1; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .cs-desv-box { order: 2; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > .cs-acao-extra { order: 3; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > div:not(.row) > button { min-height: 40px !important; }',
    'html:is(#ssm-alto, .ssm) .listagem-fila table.b-table > tbody > tr > td[data-ssm-col="acao"] > div:not(.row) > button {',
    '  width: 100% !important; min-height: 44px !important; margin: 0 !important; }',
    /* o rodapé da página precisa de folga para o botão ☰ não cobrir o último item */
    'html.ssm body { padding-bottom: 76px !important; }',

    /* --- campos e widgets ------------------------------------------------- */
    'html.ssm #layout_new input:not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]),',
    'html.ssm #layout_new select, html.ssm #layout_new textarea {',
    '  width: 100% !important; max-width: 100% !important; box-sizing: border-box !important;',
    '  min-height: 40px !important; }',
    /* 16px evita o zoom automático do Safari/iOS ao focar o campo */
    'html.ssm #layout_new input, html.ssm #layout_new select, html.ssm #layout_new textarea {',
    '  font-size: 16px !important; }',
    'html.ssm #layout_new input[type="checkbox"], html.ssm #layout_new input[type="radio"] {',
    '  width: 20px !important; height: 20px !important; min-height: 0 !important; }',
    'html.ssm #layout_new label { display: block !important; float: none !important;',
    '  width: auto !important; margin-bottom: 4px !important; }',
    'html.ssm .chosen-container, html.ssm .chosen-container-single, html.ssm .chosen-drop,',
    'html.ssm .token-input-list, html.ssm .ciap-cid-field .token-input-list {',
    '  width: 100% !important; max-width: 100% !important; box-sizing: border-box !important; }',
    /* busca com ficha (jQuery TokenInput: Exame, Procedimento, Medicação…): o
       site fixa 23px de altura com overflow escondido e a ficha flutuando; no
       celular a ficha selecionada sumia. Aqui a lista cresce e a ficha tem cor
       própria, com um × de 32px para trocar o item */
    'html.ssm ul.token-input-list { height: auto !important; min-height: 40px !important;',
    '  display: flex !important; flex-wrap: wrap !important; align-items: center !important;',
    '  gap: 4px !important; padding: 3px 30px 3px 4px !important; overflow: visible !important; }',
    'html.ssm ul.token-input-list > li.token-input-token { display: flex !important; align-items: center !important;',
    '  flex: 1 1 auto !important; min-width: 0 !important; max-width: 100% !important; height: auto !important;',
    '  float: none !important; margin: 0 !important; padding: 4px 4px 4px 10px !important; line-height: 1.3 !important;',
    '  background: #e8f0fe !important; border: 1px solid #bcd3f7 !important; border-radius: 6px !important;',
    '  color: #1f2933 !important; }',
    'html.ssm ul.token-input-list > li.token-input-token > p { float: none !important; width: auto !important;',
    '  flex: 1 1 auto !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important;',
    '  white-space: normal !important; overflow: hidden !important; display: -webkit-box !important;',
    '  -webkit-box-orient: vertical !important; -webkit-line-clamp: 2 !important; overflow-wrap: anywhere !important;',
    '  color: #1f2933 !important; font-size: 15px !important; }',
    'html.ssm ul.token-input-list > li.token-input-token > span { float: none !important; flex: 0 0 32px !important;',
    '  height: 32px !important; margin: 0 0 0 6px !important; display: inline-flex !important;',
    '  align-items: center !important; justify-content: center !important; font-size: 20px !important;',
    '  color: #55606b !important; }',
    'html.ssm ul.token-input-list > li.token-input-input-token { flex: 1 1 120px !important; min-width: 0 !important;',
    '  float: none !important; margin: 0 !important; }',
    'html.ssm ul.token-input-list > li.token-input-input-token:has(> input[style*="display: none"]) { flex: 0 0 0 !important; }',
    'html.ssm ul.token-input-list > li.token-input-input-token > input { min-height: 32px !important; margin: 0 !important; }',
    'html.ssm .chosen-container-single .chosen-single { height: auto !important;',
    '  min-height: 38px !important; line-height: 36px !important; }',
    'html.ssm #selecionar-unidade-saude { width: auto !important; max-width: 100% !important;',
    '  padding: 10px !important; }',
    'html.ssm .btn, html.ssm .ui-button, html.ssm #layout_new input[type="submit"] {',
    '  min-height: 40px !important; }',
    'html.ssm #layout_new .actions li { line-height: normal !important; margin-bottom: 8px !important; }',

    /* --- busca que flutuava sobre a lista --------------------------------- */
    'html.ssm #layout_new .top_search_form, html.ssm #layout_new .bottom_search_form {',
    '  position: static !important; right: auto !important; top: auto !important;',
    '  margin: 0 0 12px 0 !important; width: auto !important; }',
    'html.ssm #state_panel { position: static !important; }',

    /* --- tabelas: rolagem dentro da caixa, não na página ------------------ */
    'html.ssm .ssm-scroll { width: 100% !important; max-width: 100% !important;',
    '  overflow-x: auto !important; -webkit-overflow-scrolling: touch;',
    '  overscroll-behavior-x: contain; }',
    'html.ssm .ssm-scroll > table { max-width: none !important; width: auto !important;',
    '  min-width: 100% !important; }',
    'html.ssm .hastable th, html.ssm .hastable td { white-space: nowrap !important; }',
    'html.ssm .pagination { white-space: normal !important; }',
    'html.ssm #layout_new .pagination a, html.ssm #layout_new .pagination .current {',
    '  display: inline-block !important; padding: 11px 14px !important; margin-bottom: 4px !important; }',

    /* --- modais Bootstrap 2 ---------------------------------------------- */
    'html.ssm .modal { position: fixed !important; top: 8px !important; left: 8px !important;',
    '  right: 8px !important; bottom: auto !important; width: auto !important;',
    '  max-width: none !important; margin: 0 !important; max-height: calc(100% - 16px) !important;',
    '  overflow-y: auto !important; -webkit-overflow-scrolling: touch; }',
    'html.ssm .modal-body { max-height: none !important; }',

    /* --- gráficos --------------------------------------------------------- */
    'html.ssm [id^="chart-"], html.ssm .chart { max-width: 100% !important; }',

    ESCONDER_CHAT ? 'html.ssm #tawkchat-container, html.ssm .tawk-min-container,' +
                    ' html.ssm iframe[title*="chat" i] { display: none !important; }' : '',

    '}' // fim da media query
  ].join('\n');

  function injetarCSS() {
    var s = document.createElement('style');
    s.id = 'ssm-css';
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  // ------------------------------------------------------------------ gaveta
  function abrirGaveta() {
    html.classList.add('ssm-menu-aberto');
    marcarTelaAtual();
  }

  // Marca na gaveta o item da tela aberta e rola até ele: com ~40 módulos, quem
  // abre o menu quase sempre quer ir para uma tela vizinha da atual.
  function marcarTelaAtual() {
    var barra = document.querySelector('.site-menubar');
    if (!barra) return;
    var params = new URLSearchParams(location.search);
    var menuId = params.get('current_menu_id');
    var melhor = null;
    Array.prototype.forEach.call(barra.querySelectorAll('.site-menu a[href]'), function (a) {
      var u;
      try { u = new URL(a.href, location.href); } catch (e) { return; }
      if (u.origin !== location.origin && !menuId) return;
      var mesmoMenu = menuId && u.searchParams.get('current_menu_id') === menuId;
      if (mesmoMenu || (u.pathname !== '/' && u.pathname === location.pathname)) melhor = melhor || a;
    });
    Array.prototype.forEach.call(barra.querySelectorAll('.ssm-atual'), function (li) { li.classList.remove('ssm-atual'); });
    if (!melhor) return;
    // se o item está dentro de uma categoria fechada, marca a categoria
    var alvo = melhor.closest('.site-menu-item');
    while (alvo && !alvo.offsetParent) alvo = alvo.parentElement && alvo.parentElement.closest('.site-menu-item');
    if (!alvo) return;
    alvo.classList.add('ssm-atual');
    setTimeout(function () {
      try { alvo.scrollIntoView({ block: 'center' }); } catch (e) {}
    }, 30);
  }
  function fecharGaveta() { html.classList.remove('ssm-menu-aberto'); }
  function alternarGaveta() {
    if (html.classList.contains('ssm-menu-aberto')) fecharGaveta(); else abrirGaveta();
  }

  function montarControles() {
    if (!document.body) return;
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'ssm-overlay';
      overlay.addEventListener('click', fecharGaveta);
      document.body.appendChild(overlay);
    }
    if (!fab) {
      fab = document.createElement('button');
      fab.type = 'button';
      fab.addEventListener('click', function (ev) {
        ev.preventDefault();
        if (ligado) { alternarGaveta(); return; }
        ligarDeVolta(true);  // modo desligado: o mesmo botão religa os ajustes
      });
      document.body.appendChild(fab);
    }
    atualizarFab();
    montarBotaoDesktop();
  }

  function atualizarFab() {
    if (!fab) return;
    fab.className = ligado ? 'ssm-fab' : 'ssm-fab ssm-fab-off';
    fab.textContent = ligado ? '☰' : '\uD83D\uDCF1';  // ☰ / 📱
    fab.setAttribute('aria-label', ligado ? 'Abrir menu' : 'Voltar ao layout mobile');
  }

  // Escape fecha a gaveta (útil no tablet com teclado).
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') fecharGaveta();
  });

  function montarBotaoDesktop() {
    var barra = document.querySelector('.site-menubar');
    if (!barra || barra.querySelector('.ssm-desktop')) return;
    if (ESCONDER_CHAT) {
      var chat = document.createElement('a');
      chat.className = 'ssm-desktop ssm-chat';
      chat.href = '#';
      chat.textContent = '\uD83D\uDCAC Chat de suporte';
      chat.addEventListener('click', function (ev) {
        ev.preventDefault();
        fecharGaveta();
        abrirChat();
      });
      barra.appendChild(chat);
    }
    var a = document.createElement('a');
    a.className = 'ssm-desktop ssm-desligar';
    a.href = '#';
    a.textContent = 'Usar layout de desktop neste aparelho';
    a.addEventListener('click', function (ev) {
      ev.preventDefault();
      if (!confirm('Voltar ao layout de desktop neste aparelho?\n\n' +
                   'Para religar depois, toque no botão \uD83D\uDCF1 no canto da tela.')) return;
      fecharGaveta();
      desligar();
    });
    barra.appendChild(a);
  }

  // O site expõe toggleSidebar() nos ícones da navbar; no celular esses ícones
  // passam a abrir a gaveta em vez de alternar 290px/75px de margem.
  function capturarToggleDoSite() {
    var original = window.toggleSidebar;
    window.toggleSidebar = function () {
      if (ligado) { alternarGaveta(); return; }
      if (typeof original === 'function') return original.apply(this, arguments);
    };
    // os ícones usam onclick inline: troca direta é mais confiável
    var icones = document.querySelectorAll('.navbar-header .fa-bars, .navbar-header .fa-chevron-left');
    html.classList.toggle('ssm-tem-toggle', !!document.querySelector('.navbar-header .fa-bars'));
    Array.prototype.forEach.call(icones, function (el) {
      el.onclick = function (ev) { ev.preventDefault(); alternarGaveta(); };
    });
  }

  // --------------------------------------------------- tabelas e larguras fixas
  // Tabelas dentro do Vue (#app-vue: Controle de Salas) ficam como estão: enfiar
  // uma div entre o componente e a <table> quebra o patch do Vue. Elas já vêm
  // dentro de .table-responsive, que rola sozinha.
  var IGNORAR_TABELA = '.ui-datepicker, .chosen-container, .ssm-scroll, #modal-odontograma, #app-vue, .table-responsive';

  function envolverTabelas(raiz) {
    var tabelas = (raiz || document).querySelectorAll('table');
    Array.prototype.forEach.call(tabelas, function (t) {
      if (t.closest(IGNORAR_TABELA)) return;
      var pai = t.parentNode;
      if (!pai || (pai.classList && pai.classList.contains('ssm-scroll'))) return;
      var box = document.createElement('div');
      box.className = 'ssm-scroll';
      pai.insertBefore(box, t);
      box.appendChild(t);
    });
  }

  // Larguras em pixel gravadas inline (pelo Chosen, pelo jQuery UI e por views
  // antigas) não cedem a CSS externo; aqui são removidas acima de 360px.
  var IGNORAR_LARGURA = 'table, img, canvas, svg, iframe, .ui-datepicker, #modal-odontograma';

  function soltarLargurasInline(raiz) {
    var alvo = raiz || document.getElementById('layout_new');
    if (!alvo) return;
    var els = alvo.querySelectorAll('[style*="width"]');
    Array.prototype.forEach.call(els, function (el) {
      if (el.matches(IGNORAR_LARGURA) || el.closest('.ui-datepicker, #modal-odontograma')) return;
      ['width', 'minWidth'].forEach(function (prop) {
        var v = el.style[prop];
        if (!v || v.indexOf('px') < 0) return;
        if (parseFloat(v) > 360) {
          el.style[prop] = '';
          el.style.maxWidth = '100%';
        }
      });
    });
  }

  // ------------------------------------------- Controle de Salas: rótulos
  // Copia o texto do cabeçalho para cada célula (data-ssm-rot) e classifica a
  // coluna (data-ssm-col) para o CSS montar o cartão. Casa pelo texto e não pela
  // posição: o script do Pedro liga/desliga colunas (Medicação, Status...).
  function colunaPorTexto(t) {
    t = t.toLowerCase();
    if (/chegada|espera/.test(t)) return 'chegada';
    if (/nascimento/.test(t)) return 'nascimento';
    if (/munic|paciente|^nome( social)?$/.test(t)) return 'municipe';
    if (/medica/.test(t)) return 'medicacao';
    if (/m[eé]dico|respons/.test(t)) return 'medico';
    if (/risco/.test(t)) return 'risco';
    if (/senha/.test(t)) return 'senha';
    if (/status|situa/.test(t)) return 'status';
    if (/a[cç][aã]o|a[cç][oõ]es/.test(t)) return 'acao';
    return 'outro';
  }

  function rotularFila(raiz) {
    var tabelas = (raiz || document).querySelectorAll('.listagem-fila table.b-table');
    Array.prototype.forEach.call(tabelas, function (t) {
      var ths = t.querySelectorAll(':scope > thead > tr > th');
      if (!ths.length) return;
      var rot = Array.prototype.map.call(ths, function (th) {
        return (th.textContent || '').replace(/\s+/g, ' ').trim();
      });
      var linhas = t.querySelectorAll(':scope > tbody > tr');
      Array.prototype.forEach.call(linhas, function (tr) {
        Array.prototype.forEach.call(tr.children, function (td, i) {
          var r = rot[i] || '';
          // a Fila Médica deixa o cabeçalho das ações em branco: reconhece pelos botões
          var col = td.querySelector('.botao-chamar, .botao-atender, .dropdown-opcoes-atendimento')
            ? 'acao' : colunaPorTexto(r);
          if (td.getAttribute('data-ssm-rot') !== r) td.setAttribute('data-ssm-rot', r);
          if (td.getAttribute('data-ssm-col') !== col) td.setAttribute('data-ssm-col', col);
          var vazio = !td.textContent.trim() && !td.querySelector('img, svg, button, input, select, a');
          if (vazio) td.setAttribute('data-ssm-vazio', ''); else td.removeAttribute('data-ssm-vazio');
        });
      });
    });
  }

  // --------------------------------------------------------------- Tawk.to
  // O widget grava position/display inline com !important, que vence qualquer
  // CSS de fora; por isso o CSS sozinho não o escondia e o balão caía em cima
  // do botão ☰. Aqui ele é escondido pela própria API do Tawk e reaparece só
  // quando o usuário abre "Chat de suporte" na gaveta.
  var chatAberto = false;
  function tawkApi() { return window.Tawk_API && typeof window.Tawk_API.hideWidget === 'function' ? window.Tawk_API : null; }

  function ajustarTawk() {
    var api = tawkApi();
    if (!api) return;
    try {
      if (ligado && ESCONDER_CHAT && !chatAberto) api.hideWidget();
      else if (!ligado || !ESCONDER_CHAT) api.showWidget();
    } catch (e) {}
  }

  function abrirChat() {
    var api = tawkApi();
    if (!api) { alert('O chat de suporte ainda não carregou. Tente de novo em alguns segundos.'); return; }
    chatAberto = true;
    try { api.showWidget(); api.maximize(); } catch (e) {}
  }

  // Tawk_API precisa existir antes do snippet do site (que faz
  // "var Tawk_API = Tawk_API || {}"): os ganchos daqui sobrevivem a ele.
  function prepararTawk() {
    var api = window.Tawk_API = window.Tawk_API || {};
    var antesLoad = api.onLoad, antesMin = api.onChatMinimized;
    api.onLoad = function () {
      ajustarTawk();
      if (typeof antesLoad === 'function') try { antesLoad.apply(this, arguments); } catch (e) {}
    };
    api.onChatMinimized = function () {
      chatAberto = false;
      ajustarTawk();
      if (typeof antesMin === 'function') try { antesMin.apply(this, arguments); } catch (e) {}
    };
    // se o site sobrescrever os ganchos, a conferência periódica cobre
    var n = 0, t = setInterval(function () {
      ajustarTawk();
      if (++n > 30) clearInterval(t);
    }, 1000);
  }

  // A aplicação repinta listas e formulários por ajax; o observer cuida do que
  // chega depois do load.
  var pendente = null;
  function observarDOM() {
    var raiz = document.getElementById('layout_new') || document.body;
    new MutationObserver(function () {
      if (pendente) return;
      pendente = setTimeout(function () {
        pendente = null;
        if (!ligado) return;
        envolverTabelas(raiz);
        soltarLargurasInline(raiz);
        rotularFila(raiz);
      }, 150);
    }).observe(raiz, { childList: true, subtree: true });
  }

  // ------------------------------------------------- foco sem teclado surpresa
  // O site chama .focus() em campos de texto depois de várias ações (Aplicar,
  // Incluir, apagar um item, onAdd do TokenInput…). No toque isso abre o teclado
  // e cobre metade da tela. No mobile, o foco por código em campo de digitação
  // só passa se o último toque (até 1,5s antes) foi no próprio campo ou no
  // componente que o contém (lista do TokenInput, chosen, select2, rótulo).
  var ultimoToque = { alvo: null, em: 0 };
  document.addEventListener('pointerdown', function (ev) {
    ultimoToque = { alvo: ev.target, em: Date.now() };
  }, true);
  var CAMPO_TEXTO = /^(text|search|email|number|tel|url|password|date|datetime-local|time)$/i;
  function digitavel(el) {
    if (!el || !el.tagName) return false;
    if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && CAMPO_TEXTO.test(el.type || 'text');
  }
  function focoPedidoPeloToque(el) {
    var t = ultimoToque.alvo;
    if (!t || Date.now() - ultimoToque.em > 1500) return false;
    if (t === el || (el.contains && el.contains(t)) || (t.contains && t.contains(el))) return true;
    var comp = el.closest && el.closest('.token-input-list, .chosen-container, .select2-container, .input-group, label');
    if (comp && comp.contains(t)) return true;
    var lbl = t.closest && t.closest('label');
    return !!(lbl && (lbl.control === el || lbl.contains(el)));
  }
  (function () {
    var focoOriginal = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function () {
      if (ligado && digitavel(this) && !focoPedidoPeloToque(this)) return;
      return focoOriginal.apply(this, arguments);
    };
  })();

  // ------------------------------------------------------------ liga/desliga
  function ativar() {
    if (ligado) return;
    ligado = true;
    html.classList.add('ssm');
    montarControles();
    envolverTabelas(document);
    soltarLargurasInline();
    rotularFila(document);
    capturarToggleDoSite();
    ajustarTawk();
  }

  function desativar() {
    ligado = false;
    html.classList.remove('ssm', 'ssm-menu-aberto');
    atualizarFab();
    ajustarTawk();
  }

  function avaliar() {
    if (!layoutLegado()) { desativar(); return; }
    if (desativadoPeloUsuario() || !telaPequena()) {
      desativar();
      // em tela pequena, mantém o botão de religar acessível
      if (telaPequena()) montarControles();
      return;
    }
    ativar();
  }

  // --------------------------------------------------------------------- v3
  // O v3 (Nuxt, mesmo tema Remark) já tem gaveta própria para tela pequena,
  // mas abaixo de 768px o tema esconde o botão que a abre (.hidden-float) e
  // centraliza o brasão + logo da campanha em position:absolute, que transborda
  // por cima do título. Aqui só se arruma a barra; o resto do v3 fica nativo.
  var CSS_V3 = [
    '@media (max-width: 767.98px) {',
    'html.ssm3 .site-navbar { display: flex !important; flex-wrap: nowrap !important; align-items: center !important; }',
    'html.ssm3 .site-navbar .navbar-header { display: flex !important; align-items: center !important;',
    '  flex: 0 0 auto !important; width: auto !important; min-width: 0 !important; }',
    'html.ssm3 .site-navbar .navbar-header > .navbar-toolbar { display: flex !important; margin: 0 !important; }',
    'html.ssm3 .site-navbar #toggleMenubar { display: block !important; }',
    'html.ssm3 .site-navbar #toggleMenubar > .nav-link { min-width: 48px !important; }',
    'html.ssm3 .site-navbar .navbar-brand-center { position: static !important; transform: none !important;',
    '  display: flex !important; align-items: center !important; padding: 0 4px !important; height: auto !important; }',
    'html.ssm3 .site-navbar .navbar-brand-center > :not(.navbar-brand-logo) { display: none !important; }',
    'html.ssm3 .site-navbar .navbar-brand-logo { height: 40px !important; width: auto !important; }',
    'html.ssm3 .site-navbar .navbar-container { flex: 1 1 auto !important; min-width: 0 !important; margin: 0 !important;',
    '  padding: 0 !important; background: transparent !important; }',
    /* notificações, unidade e avatar: o tema só mostra com um botão que o v3 não tem */
    'html.ssm3 #site-navbar-collapse { display: flex !important; justify-content: flex-end !important; height: auto !important;',
    '  padding: 0 !important; margin: 0 !important; border: 0 !important; overflow: visible !important;',
    '  background: transparent !important; position: static !important; }',
    'html.ssm3 #site-navbar-collapse > .navbar-toolbar { display: flex !important; flex-direction: row !important;',
    '  flex-wrap: nowrap !important; align-items: center !important; margin: 0 !important; float: none !important; min-width: 0 !important; }',
    'html.ssm3 #site-navbar-collapse .nav-item.padding { display: none !important; }',
    'html.ssm3 #site-navbar-collapse .nav-item > .nav-link { padding-left: 6px !important; padding-right: 6px !important; }',
    'html.ssm3 #site-navbar-collapse .unidade-saude-atual { flex: 0 1 auto !important; min-width: 0 !important; }',
    'html.ssm3 #site-navbar-collapse .unidade-saude-atual > .nav-link { display: -webkit-box !important; -webkit-box-orient: vertical !important;',
    '  -webkit-line-clamp: 2 !important; overflow: hidden !important; white-space: normal !important;',
    '  font-size: 11px !important; line-height: 1.25 !important; padding-top: 0 !important; padding-bottom: 0 !important; }',
    'html.ssm3 body.site-navbar-collapse-show { padding-top: 4.286rem !important; }',
    '}',
    '@media (max-width: 400px) {',
    'html.ssm3 #site-navbar-collapse .unidade-saude-atual { display: none !important; }',
    '}'
  ].join('\n');
  if (/^v3/i.test(location.hostname) && !desativadoPeloUsuario()) {
    html.classList.add('ssm3');
    var cssV3 = document.createElement('style');
    cssV3.id = 'ssm-css-v3';
    cssV3.textContent = CSS_V3;
    (document.head || document.documentElement).appendChild(cssV3);
  }

  // ------------------------------------------------------------------ partida
  injetarCSS();
  if (ESCONDER_CHAT) prepararTawk();

  // Aplica a classe já no document-start para a página não piscar no layout de
  // 960px antes do DOMContentLoaded; avaliar() confirma ou desfaz em seguida.
  if (telaPequena() && !desativadoPeloUsuario()) html.classList.add('ssm');

  function iniciar() {
    avaliar();
    observarDOM();
    window.addEventListener('resize', avaliar);
    window.addEventListener('orientationchange', function () {
      setTimeout(avaliar, 300);
    });
    window.addEventListener('load', function () {
      if (ligado) { capturarToggleDoSite(); envolverTabelas(document); soltarLargurasInline(); }
    });
    // O menu do site usa PerfectScrollbar, que escuta o arrasto e chama
    // preventDefault conforme a direção e as medidas que guardou da última
    // atualização (ficam velhas ao abrir/fechar categorias). Na gaveta quem rola
    // é a própria .site-menubar: o arrasto e a roda não chegam até o plugin.
    ['touchstart', 'touchmove', 'touchend', 'wheel'].forEach(function (tipo) {
      document.addEventListener(tipo, function (ev) {
        if (!ligado || !ev.target.closest || !ev.target.closest('.site-menubar')) return;
        ev.stopPropagation();
      }, { capture: true, passive: true });
    });
    // Fecha a gaveta ao navegar — mas não quando o toque só abre uma categoria.
    // Fase de bolha, depois do handler do tema: se ele chamou preventDefault
    // (expandir submenu) ou se o item tem submenu, a gaveta fica aberta.
    document.addEventListener('click', function (ev) {
      if (!ligado || ev.defaultPrevented) return;
      var a = ev.target.closest && ev.target.closest('.site-menubar a[href]');
      if (!a || a.classList.contains('ssm-desktop')) return;
      var href = a.getAttribute('href');
      if (!href || href.charAt(0) === '#') return;
      var item = a.parentElement;
      if (item && item.querySelector('.site-menu-sub')) return;  // é categoria
      fecharGaveta();
    }, false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
