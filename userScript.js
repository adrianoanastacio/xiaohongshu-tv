/* Xiaohongshu TV: adapta o rednote.com ao controle remoto (módulo do TizenBrew).
 * Sintaxe limitada ao Chromium 76 (Tizen 6.0): não usar ?. nem ??. */
(function () {
  'use strict';
  if (window.top !== window || window.__xhsTV) return;
  if (!/(^|\.)(rednote|xiaohongshu)\.com$/.test(location.hostname)) return;
  window.__xhsTV = true;

  // ---------- Ajustes ----------
  // Não usar zoom na página: quebra o cálculo de rolagem do feed.
  var LETRA_FEED = 18;        // tamanho dos títulos no feed
  var LETRA_POST = 22;        // tamanho do texto no post aberto
  var SEGUNDOS_POR_FOTO = 6;  // modo automático
  var MAX_VIDEO = 90;         // modo automático: passa o vídeo após N segundos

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
  var foco = null, ultimaPos = null, ultimoPost = null;
  var automatico = false, relogio = null, saidaEm = 0;

  function um(s, raiz) { return (raiz || document).querySelector(s); }
  function todos(s, raiz) { return Array.from((raiz || document).querySelectorAll(s)); }
  function visivel(e) {
    if (!e || !e.isConnected) return false;
    var r = e.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden';
  }
  function post() { return um('.note-detail-mask'); }
  function janela() { return todos('.reds-modal-open, .login-container').filter(visivel).pop() || null; }

  // ---------- Aparência ----------
  function estilo() {
    if (um('#xhstv-css') || !document.head) return;
    var s = document.createElement('style');
    s.id = 'xhstv-css';
    s.textContent =
      '[data-xhstv-foco]{outline:4px solid #ff2442!important;outline-offset:3px;border-radius:14px;z-index:5}' +
      'input[data-xhstv-foco]{border-radius:99px}' +
      'section.note-item .title,section.note-item .title span{font-size:' + LETRA_FEED + 'px!important;line-height:1.35!important}' +
      '.note-detail-mask .note-scroller .title{font-size:' + (LETRA_POST + 4) + 'px!important;line-height:1.4!important}' +
      '.note-detail-mask .note-scroller .desc,.note-detail-mask .note-scroller .note-text,.note-detail-mask .note-scroller .note-text *,' +
      '.note-detail-mask .note-scroller .content{font-size:' + LETRA_POST + 'px!important;line-height:1.5!important}' +
      '.xhs-download-attribution-qr,.xhs-translate-banner{display:none!important}' +
      '#xhstv-aviso{position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:2147483647;' +
      'background:rgba(0,0,0,.85);color:#fff;font:18px sans-serif;padding:12px 24px;border-radius:99px;' +
      'opacity:0;transition:opacity .25s;pointer-events:none;white-space:nowrap}';
    document.head.appendChild(s);
  }
  var fimAviso;
  function aviso(t) {
    var a = um('#xhstv-aviso');
    if (!a) { a = document.createElement('div'); a.id = 'xhstv-aviso'; document.body.appendChild(a); }
    a.textContent = t; a.style.opacity = 1;
    clearTimeout(fimAviso);
    fimAviso = setTimeout(function () { a.style.opacity = 0; }, 2600);
  }

  // ---------- Foco e movimento ----------
  function candidatos() {
    var m = janela();
    if (m) return todos('button,a,input,[class*=close],[role=button],[role=checkbox]', m).filter(visivel);
    return todos(CARTAO + ',#search-input,a.channel,.channel-list a,a.login-btn,.channel-list button,.user-tab a,.reds-tab-item')
      .filter(visivel);
  }
  // Atributo em vez de classe: o site reescreve as classes ao reciclar os cartões.
  function marcar() {
    todos('[data-xhstv-foco]').forEach(function (x) { if (x !== foco) x.removeAttribute('data-xhstv-foco'); });
    if (foco) foco.setAttribute('data-xhstv-foco', '');
  }
  function focar(e) {
    if (!e) return;
    foco = e;
    marcar();
    e.scrollIntoView({ block: 'center', inline: 'nearest' });
    ultimaPos = e.getBoundingClientRect();
    if (e.matches(CARTAO)) ultimoPost = chave(e);
  }
  function chave(cartao) {
    var a = um('a[href*="/item/"],a[href*="/explore/"]', cartao);
    var m = a && a.getAttribute('href').match(/\/(?:item|explore)\/(\w+)/);
    return m ? m[1] : null;
  }
  function centro(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

  // O site recicla os cartões: se o focado sumiu, usa o que está mais perto.
  function garantirFoco() {
    var lista = candidatos();
    if (foco && lista.indexOf(foco) >= 0) {
      if (!foco.matches(CARTAO) || chave(foco) === ultimoPost) return foco;
    }
    var mesmo = !janela() && lista.filter(function (e) { return e.matches(CARTAO) && chave(e) === ultimoPost; })[0];
    if (!mesmo) {
      var cartoes = lista.filter(function (e) { return e.matches(CARTAO); });
      var base = cartoes.length ? cartoes : lista;
      var alvo = ultimaPos && !janela() ? centro(ultimaPos) : null;
      mesmo = alvo ? base.slice().sort(function (a, b) { return dist(a, alvo) - dist(b, alvo); })[0] : base[0];
    }
    if (mesmo) focar(mesmo);
    return mesmo;
  }
  function dist(e, p) { var c = centro(e.getBoundingClientRect()); return Math.abs(c.x - p.x) + Math.abs(c.y - p.y); }

  function mover(tecla) {
    var de = garantirFoco();
    if (!de) return false;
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
    return !!melhor;
  }

  function ativar() {
    var e = garantirFoco();
    if (!e) return;
    if (e.tagName === 'INPUT') { e.focus(); e.click(); return; }
    var alvo = e.matches(CARTAO) ? (um('a.cover', e) || e) : e;
    if (alvo.target === '_blank') alvo.target = '_self';
    alvo.click();
  }

  // ---------- Post aberto ----------
  function fecharPost() {
    var b = um('.close-circle .close') || um('.close-circle');
    if (b) b.click(); else history.back();
  }
  function fotos() { var s = um('.note-detail-mask .note-slider'); return s && s.swiper ? s.swiper : null; }
  function totalFotos(s) { return s.slides ? Array.from(s.slides).filter(function (x) { return !x.classList.contains('swiper-slide-duplicate'); }).length : 1; }
  function video() { return um('.note-detail-mask .player-container video'); }
  function passarFoto(d) {
    var s = fotos();
    if (s) { if (d > 0) s.slideNext(); else s.slidePrev(); return; }
    var v = video();
    if (v && v.duration) v.currentTime = Math.max(0, Math.min(v.duration - 0.5, v.currentTime + d * 10));
  }
  function rolarTexto(d) {
    var r = um('.note-detail-mask .note-scroller');
    if (r) r.scrollBy({ top: d * r.clientHeight * 0.6, behavior: 'smooth' });
  }
  function tocarPausar() {
    var v = video();
    if (!v) return;
    if (v.muted) { v.muted = false; if (v.paused) v.play(); aviso('Som ligado'); return; }
    if (v.paused) v.play(); else v.pause();
  }

  // Fecha o post atual e abre o vizinho na ordem do feed.
  var trocando = false;
  function outroPost(d) {
    if (trocando) return;
    trocando = true;
    if (post()) fecharPost();
    setTimeout(function () {
      trocando = false;
      if (post()) return;
      garantirFoco();
      var lista = todos(CARTAO).filter(visivel).sort(function (a, b) { return (+a.dataset.index) - (+b.dataset.index); });
      var i = lista.indexOf(foco), prox = lista[i + d];
      if (!prox) { aviso(d > 0 ? 'Carregando mais posts...' : 'Este é o primeiro post'); return; }
      focar(prox);
      ativar();
    }, 900);
  }

  // ---------- Modo automático ----------
  function alternarAutomatico(liga) {
    automatico = liga;
    clearInterval(relogio);
    aviso(liga ? 'Modo automático ligado' : 'Modo automático desligado');
    if (!liga) return;
    var id = null, inicio = 0, trocaFoto = 0, vistas = 0;
    if (!post()) ativar();
    relogio = setInterval(function () {
      if (janela()) { alternarAutomatico(false); return; }
      if (trocando) return;
      var agora = Date.now(), p = post();
      if (!p) { if (agora - inicio > 5000) { inicio = agora; outroPost(1); } return; }
      var novo = p.getAttribute('note-id') || location.pathname;
      if (novo !== id) { id = novo; inicio = trocaFoto = agora; vistas = 1; return; }
      var v = video();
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
  function voltar() {
    var m = janela();
    if (automatico) alternarAutomatico(false);
    if (m) { var f = um('[class*=close]', m); if (f) f.click(); else history.back(); return; }
    if (post()) { fecharPost(); setTimeout(garantirFoco, 700); return; }
    if (!/^\/(explore)?\/?$/.test(location.pathname)) { history.back(); return; }
    var feed = [um('#mfContainer'), document.scrollingElement].filter(function (x) { return x && x.scrollTop > 300; })[0];
    if (feed) {
      feed.scrollTop = 0;
      setTimeout(function () { focar(todos(CARTAO).filter(visivel).sort(function (a, b) { return a.dataset.index - b.dataset.index; })[0]); }, 400);
      return;
    }
    if (Date.now() - saidaEm < 3000) {
      try { window.tizen.application.getCurrentApplication().exit(); } catch (e) { aviso('Use o botão Home para sair'); }
      return;
    }
    saidaEm = Date.now();
    aviso('Aperte Voltar de novo para sair');
  }

  // ---------- Controle remoto ----------
  var usadas = Object.keys(T).map(function (k) { return T[k]; });
  function tecla(ev) {
    var k = ev.keyCode, campo = document.activeElement;
    if (usadas.indexOf(k) < 0) return;
    if (campo && campo.tagName === 'INPUT' && !/^(checkbox|radio|button)$/.test(campo.type)) {
      if (k === T.TECLADO_OK || k === T.TECLADO_CANCELA || k === T.VOLTAR || k === T.ESC || k === T.BAIXO || k === T.CIMA) campo.blur();
      if (k !== T.BAIXO && k !== T.CIMA && k !== T.VOLTAR && k !== T.ESC) return;
      if (k === T.VOLTAR || k === T.ESC) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
    }
    ev.preventDefault();
    ev.stopImmediatePropagation();

    if (k === T.VOLTAR || k === T.ESC) return voltar();
    if (k === T.PLAYPAUSE || k === T.PLAY) return alternarAutomatico(!automatico);
    if (k === T.PAUSE) { if (automatico) alternarAutomatico(false); return; }
    if (k === T.CANAL_MAIS || k === T.CANAL_MENOS) return outroPost(k === T.CANAL_MAIS ? 1 : -1);

    if (post() && !janela()) {
      if (k === T.ESQ) passarFoto(-1);
      else if (k === T.DIR) passarFoto(1);
      else if (k === T.CIMA) rolarTexto(-1);
      else if (k === T.BAIXO) rolarTexto(1);
      else if (k === T.OK) { if (video()) tocarPausar(); else passarFoto(1); }
      return;
    }
    if (k === T.OK) return ativar();
    mover(k);
  }
  window.addEventListener('keydown', tecla, true);

  // ---------- Início ----------
  function iniciar() {
    estilo();
    var t = setInterval(function () {
      estilo();
      if (!um(CARTAO)) return;
      clearInterval(t);
      if (!foco) garantirFoco();
      aviso('OK abre  •  Play: modo automático  •  Voltar: fecha');
    }, 500);
    // Na 1ª abertura o script pode chegar depois do site; se nada apareceu, recarrega uma vez.
    setTimeout(function () {
      if (um(CARTAO) || janela() || sessionStorage.getItem('xhstv-recarregou')) return;
      if (!/^\/(explore)?\/?$/.test(location.pathname)) return;
      sessionStorage.setItem('xhstv-recarregou', '1');
      location.reload();
    }, 15000);
  }
  // Mantém a moldura no lugar certo quando o feed muda ou uma janela abre.
  var janelaAntes = null, abriuQR = false;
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
  setInterval(function () {
    preferirQR();
    if (!foco || trocando || (post() && !janela())) return;
    var m = janela();
    if (m !== janelaAntes || candidatos().indexOf(foco) < 0 || (foco.matches(CARTAO) && chave(foco) !== ultimoPost)) { janelaAntes = m; garantirFoco(); }
    if (foco && !foco.hasAttribute('data-xhstv-foco')) marcar();
  }, 400);
  if (document.body) iniciar(); else document.addEventListener('DOMContentLoaded', iniciar);
})();
