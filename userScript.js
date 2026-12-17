/* Xiaohongshu TV: adapta o rednote.com ao controle remoto (módulo do TizenBrew).
 * O visual (cores, medidas, textos e botões) segue legendas-tv/app-tv/css/app.css e js/app.js, o app do Douyin.
 * O site continua funcionando por baixo: daqui só se leem os cartões e o post, e se clica neles.
 * Sintaxe limitada ao Chromium 76 (Tizen 6.0): não usar ?. nem ??. */
(function () {
  'use strict';
  if (window.top !== window || window.__xhsTV) return;
  if (!/(^|\.)(rednote|xiaohongshu)\.com$/.test(location.hostname)) return;
  window.__xhsTV = true;

  // ---------- Ajustes ----------
  var SEGUNDOS_POR_FOTO = 6;  // modo automático
  var MAX_VIDEO = 90;         // modo automático: passa o vídeo após N segundos
  var PRAZO_SITE = 15;        // segundos sem nenhum post até recarregar ou avisar
  var PRAZO_PAGINA = 30;      // o mesmo prazo enquanto a página ainda está carregando

  // O player do site cancela por engano o relógio de número 1 da página: gasta os primeiros números antes de criar os nossos.
  for (var gasto = 0; gasto < 50; gasto++) setTimeout(function () {}, 0);

  // ---------- Funções que faltam no Chromium 76 ----------
  if (!String.prototype.replaceAll) {
    Object.defineProperty(String.prototype, 'replaceAll', { configurable: true, writable: true, value: function (a, b) {
      if (a instanceof RegExp) return this.replace(a, b);
      var re = new RegExp(String(a).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      return this.replace(re, b);
    } });
  }
  if (!Promise.allSettled) {
    Promise.allSettled = function (lista) {
      return Promise.all(Array.from(lista).map(function (p) {
        return Promise.resolve(p).then(
          function (v) { return { status: 'fulfilled', value: v }; },
          function (e) { return { status: 'rejected', reason: e }; });
      }));
    };
  }
  if (!Element.prototype.replaceChildren) {
    Element.prototype.replaceChildren = function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      this.append.apply(this, arguments);
    };
  }
  if (window.crypto && !crypto.randomUUID) {
    crypto.randomUUID = function () {
      var b = crypto.getRandomValues(new Uint8Array(16));
      b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
      var h = Array.from(b).map(function (x) { return (x + 256).toString(16).slice(1); }).join('');
      return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
    };
  }

  var T = { ESQ: 37, CIMA: 38, DIR: 39, BAIXO: 40, OK: 13, VOLTAR: 10009, ESC: 27,
    CANAL_MAIS: 427, CANAL_MENOS: 428, PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19,
    TECLADO_OK: 65376, TECLADO_CANCELA: 65385 };

  var CARTAO = 'section.note-item';
  var foco = null;
  var automatico = false, relogio = null, saidaEm = 0, esperaDesde = 0, siteParado = false;

  function um(s, raiz) { return (raiz || document).querySelector(s); }
  function todos(s, raiz) { return Array.from((raiz || document).querySelectorAll(s)); }
  function visivel(e) {
    if (!e || !e.isConnected) return false;
    var r = e.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden';
  }
  function post() { return um('.note-detail-mask'); }
  function noFeed() { return /^\/(explore)?\/?$/.test(location.pathname); }
  function janela() { return todos('.reds-modal-open, .login-container').filter(visivel).pop() || null; }

  // ---------- Aparência (medidas e cores do app do Douyin, em uma tela de 1920 × 1080) ----------
  var CSS =
    '#xtv{position:fixed;left:0;top:0;width:1920px;height:1080px;overflow:hidden;z-index:2147483000;pointer-events:none;' +
      'transform-origin:0 0;color:#fff;font-family:"SamsungOne","Noto Sans CJK SC",sans-serif;font-size:30px;line-height:normal;text-align:left}' +
    '#xtv *{box-sizing:content-box}' +
    '#xtv.fora>*{display:none!important}#xtv.fora>#xhstv-aviso{display:block!important}' +
    '#xtv .xgrade{position:absolute;left:0;top:0;width:1920px;height:1080px;background:#161823;overflow:hidden;display:none}' +
    '#xtv .xgrade.show{display:block}' +
    '#xtv .xgrade::before{content:"";position:absolute;left:0;top:0;width:1920px;height:100px;z-index:2;background:linear-gradient(#161823 84%,rgba(22,24,35,0))}' +   // acaba onde começa a borda do cartão escolhido
    '#xtv .xrola{position:absolute;left:0;top:0;width:1920px;will-change:transform;transition:transform 250ms cubic-bezier(.2,.8,.2,1)}' +
    '#xtv .card{position:absolute;width:398px;height:531px;border-radius:14px;overflow:hidden;background:#2a2c38}' +
    '#xtv .card.on{transform:scale(1.05);box-shadow:0 0 0 6px #fff;z-index:1}' +
    '#xtv .card img{width:100%;height:100%;object-fit:cover;display:block}' +
    '#xtv .card .shade{position:absolute;left:0;right:0;bottom:0;height:50%;background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.8))}' +
    '#xtv .card .d{position:absolute;left:18px;right:18px;bottom:54px;font-size:25px;line-height:1.35;max-height:2.7em;overflow:hidden;' +
      'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}' +
    '#xtv .card .l{position:absolute;left:18px;right:18px;bottom:16px;font-size:24px;opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '#xtv .card .dur{position:absolute;right:12px;top:12px;padding:3px 12px;border-radius:6px;background:rgba(0,0,0,.72);font-size:22px}' +
    '#xtv .xcapa{position:absolute;left:0;top:0;width:1920px;height:1080px;background:#000;display:none}' +
    '#xtv .xcapa.show{display:block}#xtv .xcapa img{width:100%;height:100%;object-fit:contain}' +
    '#xtv .xtabs{position:absolute;left:110px;width:1700px;top:36px;overflow:hidden;opacity:0;transition:opacity .4s;z-index:3;text-shadow:0 2px 6px rgba(0,0,0,.8)}' +
    '#xtv .xtabs.show{opacity:1}#xtv .xtabs .in{display:inline-block;min-width:100%;text-align:center;white-space:nowrap;transition:transform 200ms}' +
    '#xtv .tab{display:inline-block;margin:0 24px;font-size:34px;color:rgba(255,255,255,.6);padding-bottom:8px;border-bottom:5px solid transparent}' +
    '#xtv .tab.on{color:#fff;font-weight:bold;border-bottom-color:#fff}' +
    '#xtv .tab.focus{color:#fff;font-weight:bold;background:#fe2c55;border-bottom-color:transparent;border-radius:30px;padding:4px 24px 8px;margin:0}' +
    '#xtv .xinfo{position:absolute;left:80px;bottom:64px;width:1180px;text-shadow:0 2px 6px rgba(0,0,0,.8);opacity:0;transition:opacity .4s}' +
    '#xtv .xrail{position:absolute;right:44px;bottom:120px;width:120px;text-align:center;text-shadow:0 2px 6px rgba(0,0,0,.8);opacity:0;transition:opacity .4s}' +
    '#xtv .xinfo.show,#xtv .xrail.show{opacity:1}' +
    '#xtv .autor{font-size:38px;font-weight:bold;margin-bottom:12px}' +
    '#xtv .desc{font-size:30px;line-height:1.45;max-height:2.9em;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}' +
    '#xtv .tempo{font-size:24px;margin-top:12px;opacity:.7}#xtv .dica{font-size:24px;margin-top:10px;opacity:.75}' +
    '#xtv .foto{width:104px;height:104px;margin:0 auto 24px;border-radius:52px;background:#2a2c38;box-shadow:0 0 0 4px #fff;object-fit:cover;display:block}' +
    '#xtv .act{position:relative;margin-top:8px}' +
    '#xtv .ic{display:block;width:76px;height:76px;margin:0 auto;border-radius:38px}' +
    '#xtv .ic svg{width:54px;height:54px;margin-top:11px;stroke:rgba(0,0,0,.35);stroke-width:.5px}' +
    '#xtv .n{display:block;height:34px;font-size:26px;line-height:34px;font-weight:bold;margin-top:-4px;white-space:nowrap}' +
    '#xtv .act.focus .ic{background:#fe2c55}' +
    '#xtv .tip{position:absolute;right:124px;top:16px;white-space:nowrap;display:none;padding:10px 24px;border-radius:30px;background:rgba(0,0,0,.72);font-size:26px;text-shadow:none}' +
    '#xtv .act.focus .tip{display:block}' +
    '#xtv .xprog{position:absolute;left:0;right:0;bottom:0;height:6px;background:rgba(255,255,255,.15);display:none}#xtv .xprog.show{display:block}' +
    '#xtv .xbar{height:100%;width:0;background:#fe2c55}' +
    '#xtv .xpausa{position:absolute;left:50%;top:50%;width:160px;height:160px;margin:-80px 0 0 -80px;border-radius:80px;background:rgba(0,0,0,.45);' +
      'font-size:64px;line-height:160px;text-align:center;letter-spacing:-8px;display:none}#xtv .xpausa.show{display:block}' +
    '#xtv .xload{position:absolute;left:50%;top:50%;margin:-40px 0 0 -100px;width:200px;text-align:center;display:none;z-index:3}#xtv .xload.show{display:block}' +
    '#xtv .dot{display:inline-block;width:26px;height:26px;border-radius:13px;margin:0 4px;background:#25f4ee;animation:xtvbob .9s infinite alternate}' +
    '#xtv .dot.b{background:#fe2c55;animation-delay:.45s}#xtv .xload .label{margin-top:18px;font-size:26px;opacity:.8}' +
    '@keyframes xtvbob{from{transform:translateY(-8px)}to{transform:translateY(8px)}}' +
    '#xtv .xvazio{position:absolute;left:0;top:0;width:1920px;height:1080px;background:#161823;text-align:center;display:none;z-index:4}#xtv .xvazio.show{display:block}' +
    '#xtv .xvazio .msg{margin-top:440px;font-size:38px}#xtv .xvazio .dica{margin-top:30px;opacity:.5}' +
    '#xtv .xcom{position:absolute;right:0;top:0;width:820px;height:1080px;background:rgba(22,24,35,.96);z-index:4;display:none}#xtv .xcom.show{display:block}' +
    '#xtv .ct{position:absolute;left:50px;top:46px;font-size:34px;font-weight:bold}' +
    '#xtv .cv{position:absolute;left:0;right:0;top:120px;height:900px;overflow:hidden}' +
    '#xtv .cl{position:absolute;left:0;right:0;top:0;will-change:transform;transition:transform 200ms cubic-bezier(.2,.8,.2,1)}' +
    '#xtv .ch{position:absolute;left:50px;bottom:22px;font-size:22px;opacity:.5}' +
    '#xtv .cm{position:relative;margin:0 30px;padding:16px 20px 16px 86px;border-radius:16px;min-height:60px}#xtv .cm.reply{margin-left:100px}' +
    '#xtv .cm.on{background:rgba(255,255,255,.12)}' +
    '#xtv .cm img{position:absolute;left:18px;top:18px;width:52px;height:52px;border-radius:26px;object-fit:cover;background:#2a2c38}' +
    '#xtv .nm{font-size:23px;opacity:.6}#xtv .tx{font-size:28px;line-height:1.4;margin-top:4px;word-wrap:break-word;white-space:pre-line}#xtv .mt{font-size:21px;opacity:.45;margin-top:6px}' +
    '#xtv .xbusca{position:absolute;left:0;top:0;width:1920px;height:1080px;background:rgba(0,0,0,.6);display:none;z-index:9}#xtv .xbusca.show{display:block}' +
    '#xtv .cx{position:absolute;left:260px;top:200px;width:1288px;padding:48px 56px;border-radius:28px;background:#232634}' +
    '#xtv .jt{font-size:44px;font-weight:bold}#xtv .cx input{display:block;width:1228px;margin-top:28px;padding:16px 30px;border:0;outline:0;border-radius:34px;' +
      'background:rgba(255,255,255,.12);color:#fff;font-family:inherit;font-size:34px}' +
    '#xhstv-aviso{position:absolute;left:50%;top:80px;transform:translateX(-50%);z-index:10;padding:18px 40px;border-radius:40px;' +
      'background:rgba(0,0,0,.7);font-size:30px;white-space:nowrap;opacity:0;transition:opacity .3s}' +
    // O post do site em tela cheia, sem os controles de computador.
    '.note-detail-mask{background:#000!important}' +
    '.note-detail-mask .note-container{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;' +
      'max-width:none!important;max-height:none!important;transform:none!important;transition:none!important;border-radius:0!important;background:#000!important}' +
    '.note-detail-mask .media-container{width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;border-radius:0!important;background:#000!important}' +
    '.xtv-com .note-detail-mask .media-container{width:57.3vw!important}' +
    '.note-detail-mask .player-container{width:100%!important;height:100%!important;background:#000!important}' +
    '.note-detail-mask video{object-fit:contain!important}' +
    '.note-detail-mask .interaction-container{position:absolute!important;right:0;top:0;opacity:0!important}' +
    '.note-detail-mask .swiper-slide{width:100%!important}' +
    '.note-detail-mask .close-circle,.note-detail-mask xg-controls,.note-detail-mask xg-start,.note-detail-mask .arrow-controller,' +
      '.note-detail-mask .fraction,.note-detail-mask .pagination-container,.xhs-download-attribution-qr,.xhs-translate-banner{opacity:0!important}' +
    // Só para as janelas do próprio site (login), que continuam com a moldura.
    '[data-xhstv-foco]{outline:6px solid #fe2c55!important;outline-offset:4px;border-radius:14px}';

  var ICONE = {
    like: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
    comment: 'M12 3C6.48 3 2 6.92 2 11.5c0 2.47 1.3 4.69 3.37 6.2L4.6 21.4l4.1-2.17c1.04.3 2.15.47 3.3.47 5.52 0 10-3.92 10-8.5S17.52 3 12 3z',
    collect: 'M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
    share: 'M14 8.5V4l8 7.5-8 7.5v-4.6c-5.4 0-9 1.7-12 5.6 1.1-5.6 4.4-10.6 12-11.5z'
  };
  var ui = null;
  function cria(pai, classe, texto, tag) {
    var e = document.createElement(tag || 'div');
    if (classe) e.className = classe;
    if (texto) e.textContent = texto;
    pai.appendChild(e);
    return e;
  }
  function icone(pai, nome) {
    var a = cria(pai, 'act'), ic = cria(a, 'ic', '', 'span');
    ic.innerHTML = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="' + ICONE[nome] + '"/></svg>';
    return { caixa: a, n: cria(a, 'n', '', 'span'), tip: cria(a, 'tip', '', 'span') };
  }
  // Fica fora do body para não atrapalhar o site enquanto ele monta a página.
  function montar() {
    if (ui || !document.documentElement) return;
    var s = document.createElement('style'), r = document.createElement('div');
    s.id = 'xhstv-css'; s.textContent = CSS;
    document.documentElement.appendChild(s);
    r.id = 'xtv';
    ui = { raiz: r };
    ui.capa = cria(r, 'xcapa'); ui.capaImg = cria(ui.capa, '', '', 'img');
    ui.info = cria(r, 'xinfo');
    ui.autor = cria(ui.info, 'autor'); ui.desc = cria(ui.info, 'desc'); ui.tempo = cria(ui.info, 'tempo'); ui.dica = cria(ui.info, 'dica');
    ui.rail = cria(r, 'xrail'); ui.foto = cria(ui.rail, 'foto', '', 'img');
    ui.like = icone(ui.rail, 'like'); ui.comment = icone(ui.rail, 'comment'); ui.collect = icone(ui.rail, 'collect'); ui.share = icone(ui.rail, 'share');
    ui.comment.tip.textContent = 'OK: ver texto e comentários';
    ui.grade = cria(r, 'xgrade'); ui.rola = cria(ui.grade, 'xrola');
    ui.tabs = cria(r, 'xtabs'); ui.tabsIn = cria(ui.tabs, 'in');
    ui.com = cria(r, 'xcom'); ui.comTit = cria(ui.com, 'ct'); ui.comLista = cria(cria(ui.com, 'cv'), 'cl');
    cria(ui.com, 'ch', '▲ ▼ navegam · Voltar fecha');
    ui.prog = cria(r, 'xprog'); ui.bar = cria(ui.prog, 'xbar');
    ui.pausa = cria(r, 'xpausa', '❚❚');
    ui.load = cria(r, 'xload'); cria(ui.load, 'dot', '', 'span'); cria(ui.load, 'dot b', '', 'span'); cria(ui.load, 'label', 'Carregando…');
    ui.vazio = cria(r, 'xvazio'); ui.vazioMsg = cria(ui.vazio, 'msg'); ui.vazioDica = cria(ui.vazio, 'dica');
    ui.busca = cria(r, 'xbusca'); var cx = cria(ui.busca, 'cx');
    cria(cx, 'jt', 'Buscar'); ui.campo = cria(cx, '', '', 'input'); ui.campo.type = 'text';
    cria(cx, 'dica', 'OK busca · Voltar cancela');
    ui.aviso = cria(r, ''); ui.aviso.id = 'xhstv-aviso';
    document.documentElement.appendChild(r);
  }
  function mostra(e, liga) { var c = e.className.replace(/ ?\bshow\b/, '') + (liga ? ' show' : ''); if (c !== e.className) e.className = c; }
  function texto(e, t) { if (e.textContent !== t) e.textContent = t; }
  function imagem(e, src) {
    if (e.getAttribute('src') === (src || null)) return;
    if (src) e.setAttribute('src', src); else e.removeAttribute('src');
    e.style.visibility = src ? '' : 'hidden';
  }
  var fimAviso;
  function aviso(t) {
    montar();
    if (!ui) return;
    ui.aviso.textContent = t; ui.aviso.style.opacity = 1;
    clearTimeout(fimAviso);
    fimAviso = setTimeout(function () { ui.aviso.style.opacity = 0; }, 2600);
  }

  // ---------- Leitura do feed do site ----------
  // O site só mantém uns 28 cartões na página e recicla os outros: guardamos aqui tudo o que já passou.
  var itens = [], selId = null, vista = 'grade', zona = 'grade', canal = 0, canalAntigo = null, canalEm = 0, canalRepetido = false, fimCanal;

  function chave(cartao) {
    var a = um('a[href*="/item/"],a[href*="/explore/"]', cartao);
    var m = a && a.getAttribute('href').match(/\/(?:item|explore)\/(\w+)/);
    return m ? m[1] : null;
  }
  function dentro(s, raiz) { var e = um(s, raiz); return e ? (e.textContent || '').trim() : ''; }
  function fonte(s, raiz) { var e = um(s, raiz); return e ? e.getAttribute('src') || '' : ''; }
  // "74.2K", "1.2万" e "3,166" no formato do app do Douyin.
  function numero(t) {
    var m = String(t || '').replace(/,/g, '').match(/^([\d.]+)\s*([KkMmWw万千亿]?)/);
    if (!m) return '0';
    var n = parseFloat(m[1]) * ({ k: 1e3, '千': 1e3, m: 1e6, w: 1e4, '万': 1e4, '亿': 1e8 }[m[2].toLowerCase()] || 1);
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + ' mi';
    return n >= 1e4 ? Math.floor(n / 1e3) + ' mil' : String(Math.round(n));
  }
  function rolador() { var m = um('#mfContainer'); return m && m.scrollTop > 0 ? m : document.scrollingElement; }
  function colher() {
    var cartoes = todos(CARTAO), novos = false;
    if (canalAntigo) {
      var velhos = cartoes.filter(function (c) { return canalAntigo[chave(c)]; }).length;   // um ou outro post se repete entre categorias
      var canais = todos('a.channel'), ativo = canais.map(function (a) { return a.classList.contains('active'); }).indexOf(true);
      // O site às vezes ignora o clique na categoria: repete uma vez.
      if (ativo !== canal && canais[canal] && !canalRepetido && Date.now() - canalEm > 2000) { canalRepetido = true; canais[canal].click(); }
      if ((velhos * 2 > cartoes.length || !cartoes.length) && Date.now() - canalEm < 10000) return;
      canalAntigo = null;
      if (ativo >= 0) canal = ativo;
    }
    cartoes.forEach(function (c) {
      var i = +c.dataset.index, id = chave(c);
      if (!id || !(i >= 0) || itens[i] && itens[i].id === id) return;
      if (itens[i]) { itens = []; ui.rola.textContent = ''; pintados = {}; }   // o site trocou a lista
      var r = c.getBoundingClientRect(), rol = rolador();
      itens[i] = { id: id, titulo: dentro('.title', c), capa: fonte('a.cover img', c), autor: dentro('.author .name', c), avatar: fonte('.author-avatar', c),
        curtidas: dentro('.like-wrapper .count', c), video: !!um('.play-icon', c), y: r.top + (rol ? rol.scrollTop || 0 : 0) };
      novos = true;
    });
    var l = lista();
    if (novos && !l.some(function (x) { return x.id === selId; })) {
      selId = l[0].id;
      if (vista === 'post' && !post()) { cancelarTroca(); irParaGrade(); }   // o post escolhido não existe mais
    }
    return novos;
  }
  function lista() { return itens.filter(Boolean); }
  function posicao(l) { for (var i = 0; i < l.length; i++) if (l[i].id === selId) return i; return 0; }
  function cartaoDe(id) { return todos(CARTAO).filter(function (c) { return chave(c) === id; })[0]; }
  // Leva a página do site até o cartão, para ele existir de novo e para o site buscar os próximos.
  function levarSite(it) { var r = rolador(); if (r && it) r.scrollTop = Math.max(0, it.y - 400); }
  function pedirMais() { var l = lista(); levarSite(l[l.length - 1]); }

  // ---------- Grade ----------
  var COLS = 4, LARG = 398, ALT = 531, VAO = 36, ESQ = 110, TOPO = 120, pintados = {}, fimRolar;
  function pintarGrade() {
    var l = lista(), s = posicao(l), linha = Math.floor(s / COLS), R = ALT + VAO, vivos = {};
    var linhas = Math.ceil(l.length / COLS);
    for (var i = Math.max(0, (linha - 2) * COLS); i < Math.min(l.length, (linha + 4) * COLS); i++) {
      var it = l[i], k = it.id, c = pintados[k];
      vivos[k] = true;
      if (!c) {
        c = pintados[k] = cria(ui.rola, 'card');
        imagem(cria(c, '', '', 'img'), it.capa);
        cria(c, 'shade'); cria(c, 'd', it.titulo);
        cria(c, 'l', '♥ ' + numero(it.curtidas) + (it.autor ? ' · @' + it.autor : ''));
        if (it.video) cria(c, 'dur', '▶');
      }
      c.style.left = (ESQ + (i % COLS) * (LARG + VAO)) + 'px';
      c.style.top = (TOPO + Math.floor(i / COLS) * R) + 'px';
      var classe = 'card' + (i === s && zona === 'grade' ? ' on' : '');
      if (c.className !== classe) c.className = classe;
    }
    Object.keys(pintados).forEach(function (k) { if (!vivos[k]) { ui.rola.removeChild(pintados[k]); delete pintados[k]; } });
    var off = linha === 0 ? 0 : Math.min(linha * R, Math.max(0, TOPO + linhas * R + 70 - 1080));
    ui.rola.style.transform = 'translateY(' + (-off) + 'px)';
  }
  function moverGrade(tecla) {
    var l = lista(), s = posicao(l), col = s % COLS;
    if (!l.length) { if (tecla === T.CIMA) zona = 'tabs'; return; }
    if (tecla === T.ESQ) { if (col > 0) s--; }
    else if (tecla === T.DIR) { if (col < COLS - 1 && s + 1 < l.length) s++; }
    else if (tecla === T.CIMA) { if (s < COLS) { zona = 'tabs'; return; } s -= COLS; }
    else if (tecla === T.BAIXO) {
      if (s + COLS < l.length) s += COLS;
      else if (Math.floor((l.length - 1) / COLS) > Math.floor(s / COLS)) s = l.length - 1;
      else aviso('Carregando mais posts…');
    }
    selId = l[s].id;
    clearTimeout(fimRolar);
    fimRolar = setTimeout(function () { if (s + COLS * 3 >= l.length) pedirMais(); else levarSite(l[s]); }, 150);
  }

  // ---------- Abas: categorias do site, busca e login ----------
  var NOMES = { recommend: 'Para você', fashion: 'Moda', food: 'Comida', cosmetics: 'Beleza', movie_and_tv: 'Filmes e TV', kpop: 'K-pop', career: 'Carreira',
    love: 'Relacionamentos', household_product: 'Casa', gaming: 'Jogos', travel: 'Viagem', fitness: 'Fitness', videos: 'Vídeos' };
  function botaoLogin() { return todos('a.login-btn,button.login-btn,.login-btn a,.login-btn button,.login-btn').filter(visivel).pop() || null; }
  function abas() {
    var l = todos('a.channel').map(function (a, i) {
      var nome = (a.textContent || '').trim(), id = (a.id || '').replace(/^homefeed[._]/, '').replace(/_v\d+$/, '');
      return { nome: NOMES[id] || NOMES[nome.toLowerCase()] || nome, canal: i, el: a };
    });
    if (!l.length) l.push({ nome: noFeed() ? 'Para você' : 'Resultados', canal: 0 });
    l.unshift({ nome: 'Buscar', faz: abrirBusca });
    var b = botaoLogin();
    if (b) l.unshift({ nome: 'Entrar', faz: function () { b.click(); } });
    return l;
  }
  function abaAtual(l) { for (var i = 0; i < l.length; i++) if (l[i].canal === canal) return i; return 0; }
  var abaFoco = 0;
  function pintarAbas() {
    var l = abas(), atual = abaAtual(l), alvo = zona === 'tabs' ? Math.min(abaFoco, l.length - 1) : atual;
    var assinatura = l.map(function (a) { return a.nome; }).join('|') + canal + zona + alvo;
    if (ui.tabsIn.assinatura === assinatura) return;
    ui.tabsIn.assinatura = assinatura;
    ui.tabsIn.textContent = '';
    var eles = l.map(function (a, i) { return cria(ui.tabsIn, 'tab' + (zona === 'tabs' && i === alvo ? ' focus' : i === atual ? ' on' : ''), a.nome, 'span'); });
    var x = Math.max(0, Math.min((eles[alvo].offsetLeft || 0) - 700, (ui.tabsIn.scrollWidth || 0) - 1700));
    ui.tabsIn.style.transform = 'translateX(' + (-x) + 'px)';
  }
  function trocarCanal(i) {
    var a = abas()[i];
    if (!a || !a.el || a.canal === canal) return;
    canal = a.canal;
    canalAntigo = {}; canalEm = Date.now(); canalRepetido = false;
    lista().forEach(function (x) { canalAntigo[x.id] = true; });
    itens = []; selId = null; pintados = {}; ui.rola.textContent = '';
    var r = rolador(); if (r) r.scrollTop = 0;
    a.el.click();
  }
  function moverAbas(tecla) {
    var l = abas();
    if (tecla === T.BAIXO) { zona = 'grade'; trocarCanal(abaFoco); return; }
    if (tecla === T.CIMA) return;
    abaFoco = Math.max(0, Math.min(l.length - 1, abaFoco + (tecla === T.DIR ? 1 : -1)));
    // Espera o dedo parar: cada categoria é um pedido ao site.
    clearTimeout(fimCanal);
    fimCanal = setTimeout(function () { if (zona === 'tabs') { trocarCanal(abaFoco); pintar(); } }, 600);
  }
  function abrirBusca() { mostra(ui.busca, true); ui.campo.value = ''; ui.campo.focus(); }
  function fecharBusca(vai) {
    var t = (ui.campo.value || '').trim();
    ui.campo.blur(); mostra(ui.busca, false);
    if (vai && t) location.href = '/search_result?keyword=' + encodeURIComponent(t) + '&source=web_explore_feed';
  }

  // ---------- Foco nas janelas do próprio site (login) ----------
  function candidatos() {
    var m = janela();
    return todos('button,a,input,[class*=close],[role=button],[role=checkbox]', m || document.body || document).filter(visivel);
  }
  // Atributo em vez de classe: o site reescreve as classes.
  function marcar() {
    todos('[data-xhstv-foco]').forEach(function (x) { if (x !== foco) x.removeAttribute('data-xhstv-foco'); });
    if (foco) foco.setAttribute('data-xhstv-foco', '');
  }
  function focar(e) {
    foco = e || null;
    marcar();
    if (e) e.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  function centro(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function garantirFoco() {
    var l = candidatos();
    if (!foco || l.indexOf(foco) < 0) focar(l[0]);
    return foco;
  }
  function mover(tecla) {
    var de = garantirFoco();
    if (!de) return;
    var a = de.getBoundingClientRect(), ca = centro(a), melhor = null, nota = Infinity;
    candidatos().forEach(function (e) {
      if (e === de || e.contains(de) || de.contains(e)) return;
      var b = e.getBoundingClientRect(), cb = centro(b), frente, lado, sobrepoe;
      if (tecla === T.ESQ || tecla === T.DIR) {
        frente = tecla === T.DIR ? cb.x - ca.x : ca.x - cb.x;
        lado = Math.abs(cb.y - ca.y);
        sobrepoe = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0;
        if (frente < Math.min(a.width, b.width) / 3) return;
      } else {
        frente = tecla === T.BAIXO ? cb.y - ca.y : ca.y - cb.y;
        lado = Math.abs(cb.x - ca.x);
        sobrepoe = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0;
        if (frente < Math.min(a.height, b.height) / 3) return;
      }
      var n = frente + lado * 2 + (sobrepoe ? 0 : 600);
      if (n < nota) { nota = n; melhor = e; }
    });
    if (melhor) focar(melhor);
  }
  function ativar() {
    var e = garantirFoco();
    if (!e) return;
    if (e.tagName === 'INPUT') e.focus();
    if (e.target === '_blank') e.target = '_self';
    e.click();
  }

  // ---------- Post aberto ----------
  var abertoId = null, abrindoEm = 0, pausado = false, chip = false, infoAte = 0, progAte = 0, somTentado = null, gradeEm = 0, prontoId = null;
  function fecharPost() {
    var b = um('.close-circle .close') || um('.close-circle');
    if (b) b.click(); else history.back();
  }
  function irParaGrade() { vista = 'grade'; gradeEm = Date.now(); zona = 'grade'; abertoId = null; pausado = chip = false; fecharComentarios(); levarSite(lista()[posicao(lista())]); }
  // Abre o post escolhido. Se o site já reciclou o cartão, rola até ele voltar.
  function siteVivo() { var a = um('#app'); return !a || !!a.__vue_app__; }   // antes disso o clique recarrega a página
  function abrir() {
    var l = lista(), it = l[posicao(l)], fim = Date.now() + 9000, tentou = false;
    if (!it) return;
    vista = 'post'; abertoId = prontoId = null; abrindoEm = Date.now(); pausado = chip = false; somTentado = null;
    infoAte = Date.now() + 5000;
    (function tenta() {
      var c = cartaoDe(it.id);
      if (!c || !siteVivo()) {
        if (Date.now() > fim) return;
        if (!c) levarSite(it);
        fimTroca = setTimeout(tenta, 150);
        return;
      }
      var alvo = um('a.cover', c) || c;
      if (alvo.target === '_blank') alvo.target = '_self';
      alvo.click();
      // De vez em quando o site ignora o clique: tenta só mais uma vez.
      if (!tentou && !automatico) fimTroca = setTimeout(function () { tentou = true; if (vista === 'post' && !post() && !janela()) tenta(); }, 4500);
    })();
  }
  function fotos() { var s = um('.note-detail-mask .note-slider'); return s && s.swiper ? s.swiper : null; }
  function totalFotos(s) { return s.slides ? Array.from(s.slides).filter(function (x) { return !x.classList.contains('swiper-slide-duplicate'); }).length : 1; }
  function video() { return um('.note-detail-mask .player-container video'); }
  function passarFoto(d) {
    var s = fotos(), v = video();
    if (s) { s.allowSlideNext = s.allowSlidePrev = true; if (d > 0) s.slideNext(); else s.slidePrev(); infoAte = Date.now() + 5000; return; }
    if (v && v.duration) { v.currentTime = Math.max(0, Math.min(v.duration - 0.5, v.currentTime + d * 10)); infoAte = Date.now() + 5000; progAte = Date.now() + 3000; }
  }
  function pausar() {
    var v = video();
    pausado = !pausado; chip = false;
    infoAte = Date.now() + 5000;
    if (v) { if (pausado) v.pause(); else tocar(v); }
  }
  function tocar(v) {
    var p = v.play();
    if (p && p.catch) p.catch(function (e) {   // só fica mudo se o navegador proibir o som
      if (e && e.name === 'NotAllowedError' && !pausado) { v.muted = true; v.play(); }
    });
  }
  // Tela cheia muda a largura das fotos; o vídeo do site às vezes espera um clique e começa sem som.
  function cuidarMidia(p) {
    var s = fotos(), v = s ? null : video(), id = p.getAttribute('note-id') || 'post';
    if (s && s.update && s.el && Math.abs(s.width - s.el.clientWidth) > 2) s.update();
    if (pausado || somTentado === id) return;
    if (v) { somTentado = id; v.muted = false; tocar(v); return; }
    var b = um('.note-detail-mask .player-container xg-start');
    if (b && somTentado !== id + '?' && Date.now() - abrindoEm > 1000) { somTentado = id + '?'; b.click(); }
  }

  // Fecha o post atual e abre o vizinho na ordem do feed.
  var trocando = false, fimTroca, selAntes = null;
  function cancelarTroca() {
    var havia = trocando;
    clearTimeout(fimTroca);
    trocando = false;
    if (havia) selId = selAntes;   // volta ao post de onde saiu
    return havia;
  }
  function outroPost(d) {
    if (trocando || janela()) return;
    var l = lista(), prox = l[posicao(l) + d];
    if (posicao(l) + 8 >= l.length) pedirMais();
    if (!prox) { esperaDesde = Date.now(); aviso(d > 0 ? 'Carregando mais posts…' : 'Este é o primeiro post'); return; }
    clearTimeout(fimTroca);
    trocando = true;
    fecharComentarios();
    selAntes = selId;
    vista = 'post'; selId = prox.id; abertoId = null; abrindoEm = Date.now(); pausado = chip = false;
    if (post()) fecharPost();
    var fim = Date.now() + 4000;
    fimTroca = setTimeout(function troca() {
      // Site lento: o post anterior ainda está fechando.
      if (post() && !janela() && Date.now() < fim) { fimTroca = setTimeout(troca, 200); return; }
      trocando = false;
      esperaDesde = Date.now();
      if (janela() || post()) { irParaGrade(); return; }
      abrir();
      pintar();
    }, 900);
  }

  // ---------- Texto e comentários ----------
  var comAberto = false, comSel = 0, comVistos = {}, comEls = [];
  function abrirComentarios() {
    comAberto = true; comSel = 0; comVistos = {}; comEls = [];
    ui.comLista.textContent = '';
    var p = post();
    comentario(fonte('.author-container .avatar-item', p), dentro('.author-container .username', p),
      [dentro('#detail-title', p), dentro('#detail-desc', p)].filter(Boolean).join('\n'), dentro('.bottom-container .date', p), false);
    document.documentElement.classList.add('xtv-com');
    colherComentarios();
  }
  function fecharComentarios() {
    if (!comAberto) return;
    comAberto = false;
    document.documentElement.classList.remove('xtv-com');
  }
  function comentario(foto, nome, txt, meta, resposta) {
    var c = cria(ui.comLista, 'cm' + (resposta ? ' reply' : ''));
    imagem(cria(c, '', '', 'img'), foto);
    cria(c, 'nm', nome); cria(c, 'tx', txt || '…'); cria(c, 'mt', meta);
    comEls.push(c);
  }
  function colherComentarios() {
    var p = post();
    if (!p) return;
    todos('.comment-item', p).forEach(function (c) {
      if (!c.id || comVistos[c.id]) return;
      comVistos[c.id] = true;
      var curt = dentro('.like .count', c);
      comentario(fonte('.avatar-item', c), dentro('.author .name', c), dentro('.content', c) || '[imagem]',
        [dentro('.info .date', c), /^\d/.test(curt) ? '♥ ' + numero(curt) : ''].filter(Boolean).join(' · '), c.classList.contains('comment-item-sub'));
    });
    texto(ui.comTit, 'Comentários ' + (dentro('.chat-wrapper .count', p).match(/^\d/) ? numero(dentro('.chat-wrapper .count', p)) : ''));
    comEls.forEach(function (c, i) { c.className = c.className.replace(/ on$/, '') + (i === comSel ? ' on' : ''); });
    var e = comEls[comSel], y = e ? Math.max(0, Math.min((e.offsetTop || 0) - 200, (ui.comLista.offsetHeight || 0) - 900)) : 0;
    ui.comLista.style.transform = 'translateY(' + (-y) + 'px)';
  }
  function moverComentarios(d) {
    comSel = Math.max(0, Math.min(comEls.length - 1, comSel + d));
    var r = um('.note-detail-mask .note-scroller');
    if (r && comSel > comEls.length - 6) r.scrollTop = r.scrollHeight;   // o site busca a próxima página
  }

  // ---------- Desenho ----------
  function relogioDe(s) { s = Math.floor(s || 0); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function foraDaTela() { return !!janela() || vista === 'grade' && !noFeed() && !/^\/search_result/.test(location.pathname) && !itens.length; }
  function pintar() {
    montar();
    if (!ui) return;
    ui.raiz.style.transform = innerWidth === 1920 ? '' : 'scale(' + innerWidth / 1920 + ')';
    var fora = foraDaTela();
    ui.raiz.className = fora ? 'fora' : '';
    if (fora) return;
    if (foco) focar(null);
    var l = lista(), it = l[posicao(l)], p = post(), naGrade = vista === 'grade', v = null, s = null, pronto = false;
    if (naGrade) pintarGrade();
    else if (p && !trocando) {
      s = fotos(); v = s ? null : video();
      pronto = prontoId === abertoId && !!abertoId || (v ? v.readyState >= 2 : !!s || !um('.player-container', p));
      if (pronto && abertoId && prontoId !== abertoId) infoAte = Date.now() + 5000;
      if (pronto) prontoId = abertoId;   // avançar o vídeo não traz a capa de volta
    }
    var info = pronto && !comAberto && (pausado || Date.now() < infoAte);
    mostra(ui.grade, naGrade);
    mostra(ui.tabs, naGrade);
    if (naGrade) pintarAbas();
    mostra(ui.capa, !naGrade && !pronto);
    imagem(ui.capaImg, !naGrade && it ? it.capa : '');
    mostra(ui.load, !siteParado && (naGrade ? !l.length : !pronto && Date.now() - abrindoEm > 600));
    mostra(ui.info, info); mostra(ui.rail, info);
    mostra(ui.pausa, pausado && pronto && !comAberto);
    mostra(ui.com, comAberto);
    mostra(ui.prog, pronto && !!v && (pausado || Date.now() < progAte));
    if (comAberto) colherComentarios();
    if (!pronto || !it) return;
    texto(ui.autor, '@' + (dentro('.author-container .username', p) || it.autor));
    texto(ui.desc, [dentro('#detail-title', p) || it.titulo, dentro('#detail-desc', p)].filter(Boolean).join(' · '));
    texto(ui.tempo, v ? (pausado || Date.now() < progAte ? relogioDe(v.currentTime) + ' / ' + relogioDe(v.duration) : '') :
      s && totalFotos(s) > 1 ? 'Foto ' + ((s.realIndex || 0) + 1) + ' de ' + totalFotos(s) : '');
    texto(ui.dica, !pausado ? '' : chip ? '▲ cancela · Voltar cancela' : '▼ escolhe comentários · ▲ post anterior');
    if (v && v.duration) ui.bar.style.width = v.currentTime / v.duration * 100 + '%';
    imagem(ui.foto, fonte('.author-container .avatar-item', p) || it.avatar);
    var conta = function (q) { var t = dentro('.engage-bar ' + q + ' .count', p); return /^\d/.test(t) ? numero(t) : '0'; };
    texto(ui.like.n, conta('.like-wrapper')); texto(ui.comment.n, conta('.chat-wrapper')); texto(ui.collect.n, conta('.collect-wrapper'));
    texto(ui.share.n, 'Enviar');
    ui.comment.caixa.className = 'act' + (chip ? ' focus' : '');
  }

  // ---------- Modo automático ----------
  function alternarAutomatico(liga) {
    if (liga && janela()) { aviso('Feche a janela de login para usar o modo automático'); return; }
    if (!liga) cancelarTroca();
    automatico = liga;
    clearInterval(relogio);
    aviso(liga ? 'Modo automático ligado' : 'Modo automático desligado');
    if (!liga) return;
    var id = null, inicio = 0, trocaFoto = 0, vistas = 0;
    esperaDesde = Date.now();
    if (!trocando && !post()) abrir();
    relogio = setInterval(function () {
      if (janela()) { alternarAutomatico(false); return; }
      if (trocando) return;
      var agora = Date.now(), p = post();
      if (!p) { if (agora - esperaDesde > 5000) outroPost(1); return; }
      if (pausado || comAberto) { inicio = trocaFoto = agora; return; }
      var novo = p.getAttribute('note-id') || location.pathname;
      if (novo !== id) { id = novo; inicio = trocaFoto = agora; vistas = 1; return; }
      var v = fotos() ? null : video();   // foto animada também tem um vídeo dentro
      if (v) {
        if (v.ended || (v.duration && v.currentTime > v.duration - 1.2) || agora - inicio > MAX_VIDEO * 1000) { inicio = agora; outroPost(1); }
        return;
      }
      if (agora - trocaFoto < SEGUNDOS_POR_FOTO * 1000) return;
      trocaFoto = agora;
      var s = fotos();
      if (s && vistas < totalFotos(s)) { vistas++; s.slideNext(); } else outroPost(1);
    }, 500);
  }

  // ---------- Botão Voltar ----------
  // Uma camada por vez, como no app do Douyin: comentários, seleção, post, topo do feed, sair.
  function voltar() {
    var m = janela();
    if (!m && comAberto) return fecharComentarios();
    if (!m && chip) { chip = false; return; }
    var havia = cancelarTroca();
    if (automatico) alternarAutomatico(false);
    if (m) { var f = um('[class*=close]', m); if (f) f.click(); else history.back(); return; }
    if (vista === 'post') {
      // Na troca, o post já estava fechando: basta ficar no feed.
      if (!havia && post()) fecharPost();
      irParaGrade();
      return;
    }
    if (!noFeed()) { history.back(); return; }
    var l = lista();
    if (zona === 'grade' && posicao(l) >= COLS) { selId = l[0].id; levarSite(l[0]); return; }
    if (Date.now() - saidaEm < 3000) return sair();
    saidaEm = Date.now();
    aviso('Aperte Voltar de novo para fechar');
  }
  function sair() {
    try { window.tizen.application.getCurrentApplication().exit(); } catch (e) { aviso('Use o botão Home para sair'); }
  }

  // ---------- Controle remoto ----------
  var usadas = Object.keys(T).map(function (k) { return T[k]; });
  function tecla(ev) {
    var k = ev.keyCode, campo = document.activeElement;
    if (usadas.indexOf(k) < 0) return;
    if (campo && campo.tagName === 'INPUT' && !/^(checkbox|radio|button)$/.test(campo.type)) {
      var cancela = k === T.VOLTAR || k === T.ESC || k === T.TECLADO_CANCELA;
      if (cancela || k === T.PAUSE || k === T.PLAYPAUSE) {
        cancelarTroca();
        if (automatico) alternarAutomatico(false);
      }
      if (campo === ui.campo) {
        if (!cancela && k !== T.OK && k !== T.TECLADO_OK) return;
        fecharBusca(!cancela);
        ev.preventDefault(); ev.stopImmediatePropagation();
        return;
      }
      if (cancela || k === T.TECLADO_OK || k === T.BAIXO || k === T.CIMA) campo.blur();
      if (k !== T.BAIXO && k !== T.CIMA && k !== T.VOLTAR && k !== T.ESC) return;
      if (k === T.VOLTAR || k === T.ESC) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
    }
    ev.preventDefault();
    ev.stopImmediatePropagation();
    fazer(k);
    pintar();
  }
  function fazer(k) {
    if (siteParado) {
      if (k === T.VOLTAR || k === T.ESC) sair();
      else if (k === T.OK) location.reload();
      return;
    }
    if (k === T.VOLTAR || k === T.ESC) return voltar();
    if (k === T.PLAYPAUSE || k === T.PLAY) return alternarAutomatico(!automatico);
    if (k === T.PAUSE) { cancelarTroca(); if (automatico) alternarAutomatico(false); if (vista === 'post' && !post()) irParaGrade(); return; }
    if (k === T.CANAL_MAIS || k === T.CANAL_MENOS) return outroPost(k === T.CANAL_MAIS ? 1 : -1);
    if (foraDaTela()) { if (k === T.OK) ativar(); else if (k >= T.ESQ && k <= T.BAIXO) mover(k); return; }

    if (vista === 'post') {
      if (comAberto) {
        if (k === T.CIMA) moverComentarios(-1);
        else if (k === T.BAIXO) moverComentarios(1);
        else if (k === T.ESQ) fecharComentarios();
        return;
      }
      if (!post()) return;
      if (chip) { if (k === T.OK) { chip = false; abrirComentarios(); } else if (k === T.CIMA) chip = false; return; }
      if (k === T.ESQ) passarFoto(-1);
      else if (k === T.DIR) passarFoto(1);
      else if (k === T.CIMA) outroPost(-1);
      else if (k === T.BAIXO) { if (pausado) chip = true; else outroPost(1); }
      else if (k === T.OK) pausar();
      return;
    }
    if (zona === 'tabs') {
      if (k !== T.OK) { moverAbas(k); return; }
      var a = abas()[abaFoco];
      if (a && a.faz) a.faz(); else { zona = 'grade'; trocarCanal(abaFoco); }
      return;
    }
    if (k === T.OK) return abrir();
    if (k >= T.ESQ && k <= T.BAIXO) { moverGrade(k); if (zona === 'tabs') abaFoco = abaAtual(abas()); }
  }
  window.addEventListener('keydown', tecla, true);

  // ---------- Início ----------
  function painel(msg, dica) { montar(); texto(ui.vazioMsg, msg || ''); texto(ui.vazioDica, dica || ''); mostra(ui.vazio, !!msg); }
  function iniciar() {
    var desde = Date.now();
    document.addEventListener('DOMContentLoaded', function () { desde = Date.now(); });
    pintar();
    var t = setInterval(function () {
      if (um(CARTAO)) {
        clearInterval(t);
        if (siteParado) { siteParado = false; painel(); }
        return;
      }
      if (janela() || !noFeed()) {
        desde = Date.now();
        if (siteParado) { siteParado = false; painel(); }
        return;
      }
      var prazo = document.readyState === 'loading' ? PRAZO_PAGINA : PRAZO_SITE;
      if (siteParado || Date.now() - desde < prazo * 1000) return;
      // Na 1ª abertura o script pode chegar depois do site: recarrega uma vez antes de avisar.
      if (!sessionStorage.getItem('xhstv-recarregou')) {
        sessionStorage.setItem('xhstv-recarregou', '1');
        desde = Date.now();
        location.reload();
        return;
      }
      cancelarTroca();
      if (automatico) alternarAutomatico(false);
      vista = 'grade';
      siteParado = true;
      painel('O site não abriu', 'OK tenta de novo · Voltar sai');
    }, 500);
  }
  var abriuQR = false;
  function preferirQR() {
    var m = janela();
    if (!m) { abriuQR = false; return; }
    if (abriuQR) return;
    var aba = todos('*', m).filter(function (e) { return !e.children.length && /^(QR code|扫码登录|二维码登录)$/i.test(e.textContent.trim()); })[0];
    if (!aba) return;
    abriuQR = true;
    aba.click();
    if (document.activeElement) document.activeElement.blur();
  }
  // O site muda sozinho (carrega, recicla cartões, fecha o post): a tela acompanha.
  function acompanhar() {
    montar();
    if (!ui) return;
    preferirQR();
    colher();
    var p = post();
    if (vista === 'post' && !trocando) {
      if (p) { if (!abertoId) { abertoId = p.getAttribute('note-id') || 'post'; infoAte = Date.now() + 5000; } cuidarMidia(p); }
      else if (abertoId) irParaGrade();
      else if (!automatico && Date.now() - abrindoEm > 10000) { irParaGrade(); aviso('O post não abriu. Tente de novo'); }
    } else if (vista === 'grade' && p && !trocando && Date.now() - gradeEm > 1500) { gradeEm = Date.now(); fecharPost(); }
    if (foraDaTela()) garantirFoco();
    pintar();
  }
  setInterval(acompanhar, 300);
  iniciar();
})();
