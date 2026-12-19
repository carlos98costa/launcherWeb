/* VALOR IDLE auto (baús + ovos + equipar + limpar inventário) — lógica do userscript validado (seções 2-6),
   com um interruptor por função em cada aba. O hook que cria window.__VI fica em valor-hook.js.
   Interruptores (gravados no localStorage da própria conta/aba):
     baus · equiparItens · equiparEquipe · ovos · … · limpar/reciclar (+ limparAte/reciclarAte = raridade, padrão Incomum) */
(function () {
  'use strict';
  if (window.__viAutoInstalado) return;
  window.__viAutoInstalado = true;

  /* ---------- config (do validado + interruptores) ---------- */
  var CHAVE = 'vi-auto-interruptores';
  var KEYS = ['baus', 'ovos', 'incubadora', 'diario', 'correio', 'cupons', 'equiparItens', 'equiparEquipe', 'limpar', 'reciclar'];
  /* raridades do jogo (RAR): 0 Comum … 6 Supremo. limparAte / reciclarAte = dessa raridade para baixo (padrão Incomum) */
  var RARIDADES = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico', 'Supremo'];
  var CFG = { baus: true, ovos: true, incubadora: true, diario: true, correio: true, cupons: true, equiparItens: true, equiparEquipe: true, limpar: true, limparAte: 1, reciclar: true, reciclarAte: 1, cicloMs: 30000, ovoMs: 60000, rotinaMs: 300000, limparMs: 60000, limparPausaMs: 600000, gapMs: 220, maxPorCiclo: 400, acelerador: false, off: false };
  try {
    var salvo = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    if (salvo && typeof salvo === 'object') {
      // v<2: "cupons" ainda nascia desligado e o gravar() guardava esse false de todas as contas;
      // agora ele vem ligado, então um false antigo não vale (só o que a pessoa desligar daqui em diante)
      var antigo = salvo.v !== 2;
      KEYS.forEach(function (k) { if (typeof salvo[k] === 'boolean' && !(antigo && k === 'cupons')) CFG[k] = salvo[k]; });
      ['limparAte', 'reciclarAte'].forEach(function (k) { if (Number.isInteger(salvo[k]) && salvo[k] >= 0 && salvo[k] < RARIDADES.length) CFG[k] = salvo[k]; });
    }
  } catch (e) {}
  window.__AUTO = CFG;
  // a auditoria do launcher espera isto ficar falso antes de ler a conta e fechar a aba
  window.__viAutoOcupado = function () {
    return !!(busyB || busyO || busyR || (LIMPEZAS.limpar && LIMPEZAS.limpar.busy) || (LIMPEZAS.reciclar && LIMPEZAS.reciclar.busy));
  };
  function gravar() {
    var o = { v: 2 };
    KEYS.forEach(function (k) { o[k] = CFG[k]; });
    o.limparAte = CFG.limparAte;
    o.reciclarAte = CFG.reciclarAte;
    try { localStorage.setItem(CHAVE, JSON.stringify(o)); } catch (e) {}
  }

  /* ---------- painel: interruptores + últimas linhas ---------- */
  var linhas = [], box = null, logEl = null, busyB = false, busyO = false;
  var ROTULOS = [['baus', 'abrir baús'], ['equiparItens', 'equipar melhores itens'], ['equiparEquipe', 'equipar melhor equipe'], ['ovos', 'abrir ovo'], ['incubadora', 'chocar ovos na incubadora'], ['diario', 'coletar diário (presentes + login)'], ['correio', 'pegar correio'], ['cupons', 'resgatar cupons'], ['limpar', 'limpar inventário até'], ['reciclar', 'reciclar heróis duplicados até']];
  function montarPainel() {
    if (box || !document.body) return;
    box = document.createElement('div');
    box.id = 'viAutoPainel';
    box.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99999;background:rgba(0,0,0,.78);color:#8f8;font:11px/1.35 monospace;padding:6px 8px;border-radius:6px;max-width:300px';
    var titulo = document.createElement('div');
    titulo.textContent = '⠿ VI auto';
    titulo.title = 'arraste para mover · clique em ▾ para minimizar';
    titulo.style.cssText = 'cursor:move;user-select:none';
    var mini = document.createElement('button');
    mini.type = 'button';
    mini.style.cssText = 'float:right;margin-left:8px;background:none;border:0;color:#8f8;font:inherit;cursor:pointer;padding:0';
    titulo.appendChild(mini);
    box.appendChild(titulo);
    var corpo = document.createElement('div');
    box.appendChild(corpo);
    moverEMinimizar(box, titulo, mini, corpo);
    ROTULOS.forEach(function (par) {
      var rot = document.createElement('label');
      rot.style.cssText = 'display:block;cursor:pointer';
      var cx = document.createElement('input');
      cx.type = 'checkbox';
      cx.setAttribute('data-vi-auto', par[0]);
      cx.checked = !!CFG[par[0]];
      cx.style.cssText = 'margin-right:5px;vertical-align:middle';
      cx.addEventListener('change', function () {
        CFG[par[0]] = cx.checked; gravar(); say(par[1] + (cx.checked ? ': ligado' : ': desligado'));
        // religar o interruptor de cupons força a checagem na hora (sem esperar o ciclo de 5 min)
        if (par[0] === 'cupons' && cx.checked) {
          var V = window.__VI;
          if (!CFG.off && V && V.ACCT && V.ACCT().user) checarCuponsAgora(V);
        }
      });
      rot.appendChild(cx);
      rot.appendChild(document.createTextNode(par[1]));
      if (LIMPEZAS[par[0]]) rot.appendChild(seletorRaridade(par[0]));
      corpo.appendChild(rot);
    });
    logEl = document.createElement('div');
    logEl.style.cssText = 'margin-top:4px;white-space:pre-wrap;color:#6c6;pointer-events:none';
    corpo.appendChild(logEl);
    document.body.appendChild(box);
  }
  /* painel arrastável pelo título e minimizável; posição e estado ficam salvos na aba */
  function moverEMinimizar(box, barra, botao, corpo) {
    var CHAVE = 'vi-auto-painel', st = {};
    try { st = JSON.parse(localStorage.getItem(CHAVE) || '{}') || {}; } catch (e) {}
    function salvar() { try { localStorage.setItem(CHAVE, JSON.stringify(st)); } catch (e) {} }
    function aplicar() {
      corpo.style.display = st.min ? 'none' : '';
      botao.textContent = st.min ? '▸' : '▾';
      botao.title = st.min ? 'mostrar' : 'minimizar';
      if (typeof st.x === 'number' && typeof st.y === 'number') {
        box.style.left = Math.max(0, st.x) + 'px'; box.style.top = Math.max(0, st.y) + 'px'; box.style.bottom = 'auto';
      }
    }
    aplicar();
    botao.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); st.min = !st.min; salvar(); aplicar(); });
    barra.addEventListener('pointerdown', function (ev) {
      if (ev.target === botao || ev.button > 0 || !box.getBoundingClientRect) return;
      var r = box.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
      function mover(e) {
        st.x = Math.min(Math.max(0, e.clientX - dx), (window.innerWidth || 9999) - 40);
        st.y = Math.min(Math.max(0, e.clientY - dy), (window.innerHeight || 9999) - 20);
        aplicar();
      }
      function soltar() { document.removeEventListener('pointermove', mover); document.removeEventListener('pointerup', soltar); salvar(); }
      document.addEventListener('pointermove', mover);
      document.addEventListener('pointerup', soltar);
      if (ev.preventDefault) ev.preventDefault();
    });
  }
  /* "limpar inventário até [Épico]" / "reciclar heróis duplicados até [Épico]":
     a raridade escolhida e todas abaixo dela entram na limpeza */
  function seletorRaridade(chave) {
    var L = LIMPEZAS[chave], sel = document.createElement('select');
    sel.setAttribute('data-vi-auto-ate', chave);
    sel.style.cssText = 'margin-left:5px;font:inherit;background:#111;color:#8f8;border:1px solid #363;border-radius:3px';
    RARIDADES.forEach(function (nome, r) {
      var op = document.createElement('option');
      op.value = String(r);
      op.textContent = nome;
      if (r === CFG[L.ate]) op.selected = true;
      sel.appendChild(op);
    });
    sel.value = String(CFG[L.ate]);
    sel.addEventListener('change', function () {
      var r = parseInt(sel.value, 10);
      if (!(r >= 0 && r < RARIDADES.length)) return;
      CFG[L.ate] = r; gravar(); L.pausa = 0;
      say(L.titulo + ': até ' + RARIDADES[r] + ' (fica ' + (RARIDADES[r + 1] || 'nada') + ' para cima)');
    });
    return sel;
  }
  function ui() { montarPainel(); if (logEl) logEl.textContent = linhas.join('\n'); }
  function say(m) { linhas.push(new Date().toLocaleTimeString('pt-BR').slice(0, 8) + ' ' + m); if (linhas.length > 6) linhas.shift(); ui(); console.log('[VI auto]', m); }
  var wait = function (ms) { return new Promise(function (z) { setTimeout(z, ms); }); };

  /* ---------- 3. clique nos botões do jogo (Montar melhor equipe / Equipar melhores itens) ---------- */
  function clicar(act) {
    var b = document.querySelector('[data-act="' + act + '"]:not([disabled])') || document.querySelector('[data-act="' + act + '"]');
    if (!b) return false;
    try { b.click(); return true; } catch (e) { return false; }
  }
  async function equiparTudo(motivo) {
    if (!CFG.equiparEquipe && !CFG.equiparItens) return;
    await wait(300);
    var t = null, i = null;
    if (CFG.equiparEquipe) { t = clicar('bestTeam'); await wait(900); }
    if (CFG.equiparItens) i = clicar('bestItems');
    say('equipar (' + motivo + '):' + (t === null ? '' : ' equipe=' + (t ? 'ok' : 'sem botão')) + (i === null ? '' : ' itens=' + (i ? 'ok' : 'sem botão')));
  }

  /* ---------- 3b. limpezas: itens soltos e heróis duplicados da raridade escolhida para baixo ----------
     Usam as próprias ações em massa do jogo, tratadas por delegação no document: um <select data-chg>
     grava o filtro (UI.filters.X) e um <button data-act> roda a ação. Um par escondido criado aqui dispara
     exatamente a mesma venda/reciclagem, com as regras e a chamada ao servidor do jogo (stSellCmd).
       · itens  — aba Itens, "Vender itens soltos até [X]": sellItemR + sellItems
                  vende S.items com !eq && !lk && !rf && r <= X (equipados, bloqueados e refinados ficam)
       · heróis — reserva, "Reciclar duplicatas até [X]": dupR + recycle (dupesToRecycle do jogo)
                  fica a melhor cópia de cada herói (r, depois nível, depois soma dos atributos);
                  os em uso (equipe, PvP ataque/defesa, Boss da Guild, expedição) e bloqueados ficam. */
  function estadoDe(V) { try { return V.S() || {}; } catch (e) { return {}; } }
  function itensLimpaveis(V, ate) {
    return (estadoDe(V).items || []).filter(function (it) {
      if (!it || it.eq || it.lk) return false;
      if (Number.isInteger(it.rf) && it.rf > 0) return false;
      return (it.r | 0) <= ate;
    });
  }
  function heroiEmUso(s, h) {
    var pvp = s.pvp || {}, tem = function (l) { return Array.isArray(l) && l.indexOf(h.id) >= 0; };
    return tem(s.party) || tem(pvp.atk) || tem(pvp.def) || tem(s.gbt) || !!h.ex;
  }
  function duplicatasRecicla(V, ate) {
    var s = estadoDe(V), herois = s.heroes || [], melhor = {}, i, h;
    var nota = function (x) { return (x.r | 0) * 1e6 + (x.lv | 0) * 1e3 + (x.b || []).reduce(function (a, v) { return a + (+v || 0); }, 0); };
    for (i = 0; i < herois.length; i++) { h = herois[i]; if (h && (!melhor[h.a] || nota(h) > nota(melhor[h.a]))) melhor[h.a] = h; }
    return herois.filter(function (x) { return x && !heroiEmUso(s, x) && !x.lk && melhor[x.a] !== x && (x.r | 0) <= ate; });
  }
  var LIMPEZAS = {
    limpar: { ate: 'limparAte', chg: 'sellItemR', act: 'sellItems', candidatos: itensLimpaveis, titulo: 'limpar inventário', oque: 'item(ns)', feito: 'vendidos', pausa: 0, busy: false },
    reciclar: { ate: 'reciclarAte', chg: 'dupR', act: 'recycle', candidatos: duplicatasRecicla, titulo: 'reciclar duplicatas', oque: 'herói(s) duplicado(s)', feito: 'reciclados', pausa: 0, busy: false },
  };
  function acionarNoJogo(chg, act, ate) {
    var caixa = document.createElement('div');
    caixa.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden';
    var sel = document.createElement('select');
    sel.setAttribute('data-chg', chg);
    var op = document.createElement('option');
    op.value = String(ate); op.textContent = String(ate); op.selected = true;
    sel.appendChild(op);
    caixa.appendChild(sel);
    var bt = document.createElement('button');
    bt.setAttribute('data-act', act);      // sem data-confirm: o jogo executa direto
    caixa.appendChild(bt);
    document.body.appendChild(caixa);
    try {
      sel.value = String(ate);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      bt.click();
    } finally {
      try { caixa.remove(); } catch (e) {}
    }
  }
  async function limpeza(V, chave, motivo) {
    var L = LIMPEZAS[chave];
    if (L.busy || !CFG[chave]) return 0;
    if (L.pausa && Date.now() < L.pausa) return 0;
    L.busy = true;
    try {
      var ate = CFG[L.ate], antes = L.candidatos(V, ate);
      if (!antes.length) return 0;
      try { acionarNoJogo(L.chg, L.act, ate); } catch (e) { say(L.titulo + ': ERRO ' + String(e && e.message).slice(0, 45)); return 0; }
      await wait(1500);
      var feitos = antes.length - L.candidatos(V, ate).length;
      if (feitos <= 0) {
        // o jogo recusou (servidor sem venda liberada, sem conexão…): o aviso dele aparece no toast.
        L.pausa = Date.now() + CFG.limparPausaMs;
        say(L.titulo + ': o jogo não aceitou ' + antes.length + ' ' + L.oque + '; tento de novo em ' + Math.round(CFG.limparPausaMs / 60000) + ' min');
        return 0;
      }
      L.pausa = 0;
      say(L.titulo + ' (' + motivo + '): ' + feitos + ' ' + L.oque + ' até ' + RARIDADES[ate] + ' ' + L.feito);
      return feitos;
    } finally { L.busy = false; }
  }
  function limparInventario(V, motivo) { return limpeza(V, 'limpar', motivo); }
  function reciclarDuplicatas(V, motivo) { return limpeza(V, 'reciclar', motivo); }
  /* depois de equipar (o que foi para a equipe/herói fica protegido): itens e depois heróis */
  async function limpezas(V, motivo) {
    if (CFG.limpar) await limparInventario(V, motivo);
    if (CFG.reciclar) await reciclarDuplicatas(V, motivo);
  }

  /* Pós-lançamento o servidor trata "abrir vários de uma vez" como vantagem do VIP: sem VIP só o
     Baú Branco (fora da masmorra) abre em leva, até 10 por vez (W10_DAY=10 vezes/dia); o resto é 1 a 1. */
  function loteBau(vip, k, masm, resta) {
    if (vip) return Math.min(200, resta);
    if (k === 'branco' && !masm) return Math.min(10, resta);
    return 1;
  }

  /* ---------- 4. baús: todos os tipos + masmorra, e equipa se entrou coisa nova ---------- */
  async function sweepBaus(V) {
    if (busyB) return; busyB = true;
    try {
      var uid = V.ACCT().user.uid, st = null;
      try { st = await V.read('state', uid); } catch (e) { say('state: ' + String(e && e.message).slice(0, 45)); return; }
      if (!st || !st.chests) { say('sem estado do servidor'); return; }
      var vip = false; try { vip = typeof V.vipOn === 'function' && !!V.vipOn(); } catch (e) {}
      var tipos = ['branco', 'azul', 'dourado', 'vermelho'], total = 0, novos = 0, melhorR = -1, i, k, n, c, r, got, g, res, j, e0, kk, a, um1, msg;
      for (i = 0; i < tipos.length; i++) {
        k = tipos[i]; n = st.chests[k] | 0; g = 0; um1 = false;
        while (n > 0 && g++ < CFG.maxPorCiclo && total < CFG.maxPorCiclo) {
          c = um1 ? 1 : loteBau(vip, k, false, n);
          try {
            r = await V.mkCall('chest', { k: k, n: c, key: 'auto' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) });
            res = r.res || []; got = res.length; total += got; n -= got;
            for (j = 0; j < res.length; j++) {
              e0 = res[j];
              if (e0 && !e0.sold) { novos++; if (e0.obj && e0.obj.r > melhorR) melhorR = e0.obj.r; }
            }
            if (!got) { say(k + ': servidor liberou 0'); break; }
          } catch (e) {
            msg = String(e && e.message || '');
            if (!um1 && c > 1 && /vantagem do VIP|Abrir 10 juntos/.test(msg)) { um1 = true; continue; }   // sem VIP: cai para 1 a 1
            say(k + ': ERRO ' + msg.slice(0, 45)); break;
          }
          await wait(CFG.gapMs);
        }
        if ((st.chests[k] | 0) > 0 && n < (st.chests[k] | 0)) say(k + ': +' + ((st.chests[k] | 0) - n));
      }
      var dch = V.S().dchests || [], dc = {};
      for (i = 0; i < dch.length; i++) { kk = dch[i].c + ':' + dch[i].slot; dc[kk] = (dc[kk] || 0) + 1; }
      var ks = Object.keys(dc), restaD, abD, gd;
      for (i = 0; i < ks.length; i++) {
        a = ks[i].split(':'); restaD = dc[ks[i]]; abD = 0; gd = 0;
        while (restaD > 0 && gd++ < CFG.maxPorCiclo) {
          try {
            r = await V.mkCall('chest', { k: a[0], slot: a[1], n: loteBau(vip, a[0], true, restaD), key: 'autod' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) });
            res = r.res || []; if (!res.length) break;
            for (j = 0; j < res.length; j++) { e0 = res[j]; if (e0 && !e0.sold) { novos++; if (e0.obj && e0.obj.r > melhorR) melhorR = e0.obj.r; } }
            abD += res.length; restaD -= res.length;
          } catch (e) { say('masm ' + ks[i] + ': ' + String(e && e.message).slice(0, 40)); break; }
          await wait(CFG.gapMs);
        }
        if (abD) say('masm ' + ks[i] + ': +' + abD);
      }
      if (total > 0) {
        try { await V.mkSync(); } catch (e) {}
        try { V.renderTop(); V.renderPanel(); } catch (e) {}
      }
      if (novos > 0) {
        say('loot novo: ' + novos + (melhorR >= 0 ? ' (melhor r' + melhorR + ')' : ''));
        await equiparTudo(novos + ' novo(s)');
        // equipa primeiro (o que vai para o herói fica protegido), depois vende o resto até a raridade escolhida
        if (CFG.limpar || CFG.reciclar) { await wait(1200); await limpezas(V, 'após baús'); }
      }
    } finally { busyB = false; }
  }

  /* ---------- 5. ovos ---------- */
  async function sweepOvos(V) {
    if (busyO) return; busyO = true;
    try {
      var r = null;
      try { r = await V.rkCall('pt', { op: 'me' }); } catch (e) { say('ovos: ' + String(e && e.message).slice(0, 40)); return; }
      var p = r && r.pt; if (!p) return;
      var agora = p.now, nx = p.next || {}, i, g, n, ro, pp;
      if (CFG.ovos) {
        if (nx.comum && agora >= nx.comum) {
          try {
            var re = await V.rkCall('pt', { op: 'egg', k: 'comum' });
            say('ovo comum coletado');
            if (re && re.pt) p = re.pt;
          } catch (e) { say('ovo comum: ' + String(e && e.message).slice(0, 40)); }
        }
        /* o ovo comum coletado cai na bandeja (ec): é preciso ABRIR, em levas de até 10 (op "open"),
           como o botão "Chocar/Abrir N" da bandeja do jogo. Só coletar deixava os ovos acumulando. */
        var abertos = 0, ec = p.ec | 0;
        g = 0;
        while (ec > 0 && g++ < 30) {
          n = Math.min(ec, 10);
          try {
            ro = await V.rkCall('pt', { op: 'open', n: n });
            abertos += n;
            pp = ro && ro.pt;
            ec = pp && pp.ec != null ? (pp.ec | 0) : ec - n;
            if (pp) p = pp;
          } catch (e) { say('abrir ovos: ' + String(e && e.message).slice(0, 45)); break; }
          await wait(CFG.gapMs);
        }
        if (abertos > 0) { say('abriu ' + abertos + ' ovo(s) comum(ns)'); await equiparTudo('ovos abertos'); if (CFG.reciclar) { await wait(1200); await reciclarDuplicatas(V, 'após ovos'); } }
      }
      /* incubadora: choca o que está pronto (libera vaga) e põe os ovos raros nas vagas livres,
         repetindo até acabar ovo ou vaga. A cada passo o estado vem da resposta do servidor. */
      if (CFG.incubadora) {
        var chocou = 0;
        g = 0;
        while (g++ < 12) {
          var inc = p.inc || [], pronto = -1, agoraI = p.now != null ? p.now : agora;
          // no jogo "ok" = ovo pronto (botão "Abrir"); sem "ok" ainda vale se o fim já passou
          for (i = 0; i < inc.length; i++) if (inc[i] && (inc[i].ok || agoraI >= inc[i].end)) { pronto = i; break; }
          if (pronto >= 0) {
            try {
              ro = await V.rkCall('pt', { op: 'hatch', i: pronto });
              chocou++; say('chocou ovo i=' + pronto);
              pp = ro && ro.pt;
              if (!pp) { var rm = await V.rkCall('pt', { op: 'me' }); pp = rm && rm.pt; }
              if (!pp) break;
              p = pp;
            } catch (e) { say('hatch ' + pronto + ': ' + String(e && e.message).slice(0, 40)); break; }
          } else if (p.eg > 0 && inc.length < (p.incMax || 0)) {
            try {
              ro = await V.rkCall('pt', { op: 'inc' });
              say('ovo raro -> incubadora');
              pp = ro && ro.pt;
              if (!pp) { var rm2 = await V.rkCall('pt', { op: 'me' }); pp = rm2 && rm2.pt; }
              if (!pp) break;
              p = pp;
            } catch (e) { say('inc: ' + String(e && e.message).slice(0, 40)); break; }
          } else break;
          await wait(CFG.gapMs);
        }
        if (chocou > 0) { await equiparTudo(chocou + ' ovo(s) chocado(s)'); if (CFG.reciclar) { await wait(1200); await reciclarDuplicatas(V, 'após chocar'); } }
      }
      if (CFG.incubadora && CFG.acelerador && p.accLeft > 0 && p.dia > 0 && (p.inc || []).length) {
        try { await V.rkCall('pt', { op: 'acc', i: 0 }); say('acelerador usado'); } catch (e) {}
      }
    } finally { busyO = false; }
  }


  /* ---------- 5b. diário, correio e cupons (mesmas chamadas do auditor validado) ---------- */
  var busyR = false, socialTentado = false, avisouDiario = {}, avisouPost = false;
  var CUPONS_PADRAO = ['BETA2ON', 'VALOR2MIL', 'ISATEAMO', 'BETALINDO', 'VALOR', 'BETACHINA', 'BETASABADO', 'BETALEGAL', 'BETA3K'];
  function listaCupons() {
    var salvo = '', lista = [], i, c;
    var fontes = window.__viCupons;
    if (!Array.isArray(fontes)) {
      try { salvo = localStorage.getItem('vi_codes') || ''; } catch (e) {}
      fontes = salvo.split(/\s+/).concat(CUPONS_PADRAO);
    }
    for (i = 0; i < fontes.length; i++) {
      c = String(fontes[i] || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length >= 4 && c.length <= 24 && lista.indexOf(c) < 0) lista.push(c);
    }
    return lista;
  }
  // v2: a v1 gravava "ok" para qualquer resposta (o servidor recusa com {bad} sem lançar erro) — descarta esses registros
  function chaveCupons(V) { return 'vi-auto-cupons2:' + (V.ACCT().user && V.ACCT().user.uid); }
  function lerFeitos(V) { try { return JSON.parse(localStorage.getItem(chaveCupons(V)) || '{}') || {}; } catch (e) { return {}; } }
  function gravarFeitos(V, f) { try { localStorage.setItem(chaveCupons(V), JSON.stringify(f)); } catch (e) {} }

  /* diário: presentes (d/w/m), login do dia e, uma vez por sessão, os prêmios de redes sociais */
  async function sweepDiario(V) {
    var ks = ['d', 'w', 'm'], i, k;
    for (i = 0; i < ks.length; i++) {
      k = ks[i];
      try { await V.mkCall('freeGet', { k: k }); if (!avisouDiario[k]) { avisouDiario[k] = 1; say('diário: presente ' + k + ' coletado'); } } catch (e) {}
      await wait(400);
    }
    try { await V.mkCall('login', {}); } catch (e) {}
    if (!socialTentado) {
      socialTentado = true;
      var so = ['dc', 'ig', 'tt', 'x'];
      for (i = 0; i < so.length; i++) { try { await V.mkCall('social', { k: so[i] }); } catch (e) {} await wait(400); }
    }
  }

  /* correio: pega todas as cartas ainda não pegas (post → postGet), em até 3 rodadas */
  async function sweepCorreio(V) {
    var total = 0, t, j, r, box, c, abertas;
    for (t = 0; t < 3; t++) {
      try { r = await V.mkCall('post', {}); } catch (e) { if (!avisouPost) { avisouPost = true; say('correio: ' + String(e && e.message).slice(0, 45)); } return 0; }
      box = (r && (r.post || r.box)) || (Array.isArray(r) ? r : []);
      if (!box.length) break;
      abertas = 0;
      for (j = 0; j < box.length; j++) {
        c = box[j];
        if (!c || c.got) continue;
        try { await V.mkCall('postGet', { id: c.id }); total++; abertas++; } catch (e) {}
        await wait(300);
      }
      if (!abertas) break;
      await wait(800);
    }
    if (total > 0) say('correio: ' + total + ' carta(s) pegas');
    return total;
  }

  /* cupons: cada código é tentado uma vez por conta (a resposta final do jogo fica guardada) */
  async function sweepCupons(V) {
    var lista = listaCupons(), feitos = lerFeitos(V), novos = 0, i, cod;
    for (i = 0; i < lista.length; i++) {
      cod = lista[i];
      if (feitos[cod] || (Array.isArray(window.__viCupons) && listaCupons().indexOf(cod) < 0)) continue;
      // o servidor (op "code") responde a recusa como {bad:'...'} SEM lançar erro: só {ok} é resgate de verdade
      var msg = '';
      try {
        var r = await V.mkCall('code', { code: cod });
        msg = r && r.bad ? String(r.bad) : (r && r.ok ? '' : 'sem resposta do jogo');
      } catch (e) { msg = String((e && e.message) || e); }
      if (!msg) {
        feitos[cod] = { r: 'ok', em: Date.now() }; novos++; say('cupom ' + cod + ': resgatado');
      } else if (/espere|muitos c[oó]digos|tente de novo|rede|timeout|sem resposta/i.test(msg)) {
        // bloqueio temporário ("Muitos códigos errados. Espere 1 hora") ou falha: para e tenta na próxima rodada
        say('cupons: ' + msg.slice(0, 50)); break;
      } else {
        feitos[cod] = { r: 'final', msg: msg.slice(0, 80), em: Date.now() };   // já usado / vencido / inválido / esgotado
        say('cupom ' + cod + ': ' + msg.slice(0, 40));
      }
      gravarFeitos(V, feitos);
      await wait(600);
    }
    gravarFeitos(V, feitos);
    return novos;
  }

  async function sweepRotina(V) {
    if (busyR) return; busyR = true;
    try {
      if (CFG.diario) await sweepDiario(V);
      var cartas = 0, cupons = 0;
      if (CFG.cupons) cupons = await sweepCupons(V);
      // o prêmio de cupom chega como carta: pega logo em seguida
      if (CFG.correio || cupons > 0) cartas = await sweepCorreio(V);
      if (cartas > 0 && CFG.baus) sweepBaus(V);          // carta costuma trazer baús
    } finally { busyR = false; }
  }

  /* religar o interruptor de cupons: tenta os códigos agora (mesma ordem da rotina: cupom → correio → baú) */
  async function checarCuponsAgora(V) {
    if (busyR) return; busyR = true;
    try {
      say('cupons: checando agora…');
      var novos = await sweepCupons(V);
      if (novos > 0) { var cartas = await sweepCorreio(V); if (cartas > 0 && CFG.baus) sweepBaus(V); }
    } finally { busyR = false; }
  }

  /* ---------- 6. piloto ---------- */
  function ligar() {
    var V = window.__VI;
    if (!V || !V.ACCT || !V.ACCT().user) return false;
    say('auto ligado · de ' + Math.round(CFG.cicloMs / 1000) + ' em ' + Math.round(CFG.cicloMs / 1000) + ' s');
    setInterval(function () { if (!CFG.off && CFG.baus) sweepBaus(V); }, CFG.cicloMs);
    setInterval(function () { if (!CFG.off && (CFG.ovos || CFG.incubadora)) sweepOvos(V); }, CFG.ovoMs);
    setInterval(function () { if (!CFG.off && (CFG.diario || CFG.correio || CFG.cupons)) sweepRotina(V); }, CFG.rotinaMs);
    setInterval(function () { if (!CFG.off && (CFG.limpar || CFG.reciclar)) limpezas(V, 'ciclo'); }, CFG.limparMs);
    setTimeout(function () { if (!CFG.off && (CFG.limpar || CFG.reciclar)) limpezas(V, 'início'); }, 12000);
    setTimeout(function () { if (!CFG.off && CFG.baus) sweepBaus(V); }, 4000);
    setTimeout(function () { if (!CFG.off && (CFG.diario || CFG.correio || CFG.cupons)) sweepRotina(V); }, 8000);
    setTimeout(function () { if (!CFG.off && (CFG.ovos || CFG.incubadora)) sweepOvos(V); }, 6000);
    return true;
  }
  (function tenta() { montarPainel(); if (!ligar()) setTimeout(tenta, 800); })();
})();
