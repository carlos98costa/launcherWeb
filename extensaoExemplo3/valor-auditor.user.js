// ==UserScript==
// @name         VALOR IDLE — auditor v5 (maratona resumível + correio)
// @match        https://valoridle.com.br/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==
(function () {
  'use strict';

  /* Só roda no jogo. `__viForcarHost` é a costura usada pelos testes do launcher
     para exercitar o script numa página local. */
  var VI_HOST = /(^|\.)valoridle\.com\.br$/i;
  if (!VI_HOST.test(location.hostname) && !window.__viForcarHost) return;

  var RN = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico', 'Supremo'];
  var CUPONS = 'BETA2ON\nVALOR2MIL\nISATEAMO\nBETALINDO\nVALOR\nBETACHINA\nBETASABADO\nBETALEGAL\nBETA3K';
  var DOM = 'buslink24.com';
  var cfg = { codes: '' };
  (function cupons() {          /* sempre junta os cupons novos aos já salvos, sem perder os que você adicionou */
    var def = CUPONS.split(/\s+/).filter(Boolean), salvo = '';
    try { salvo = localStorage.getItem('vi_codes') || ''; } catch (e) {}
    var lista = (salvo || CUPONS).split(/\s+/).filter(Boolean), i;
    for (i = 0; i < def.length; i++) if (lista.indexOf(def[i]) < 0) lista.push(def[i]);
    cfg.codes = lista.join('\n');
    try { localStorage.setItem('vi_codes', cfg.codes); } catch (e) {}
  })();
  var L = { n: 4, gap: 15 };
  var MAR = { ativo: 0, i: 0, n: 4, gap: 15, sairTry: 0, ultimo: '' };
  var saida = [];
  var STATS = ['atk', 'def', 'as', 'ms', 'crit', 'sup']; // ordem dos atributos, igual à do jogo
  // Credenciais ficam em texto puro no armazenamento local deste navegador.
  /* ---------- cupons: o que cada conta já resgatou ----------
     O jogo normaliza o cupom (postCodeNorm: maiúsculas, só letras/números, 4 a 24) e devolve
     o motivo da recusa como erro na chamada ('mk code'). Aqui a gente guarda, por código, o
     resultado de cada tentativa — assim uma conta antiga só tenta o que ainda não foi resgatado. */
  var CUPOM_REGRAS = [
    ['ja-usado', /j[aá]\s*(foi\s*)?(usad|utiliz|resgat|peg)/i],
    ['expirado', /expir/i],
    ['encerrado', /encerrad|acabou|esgotad|indispon|limite atingido/i],
    ['invalido', /inv[aá]lid|n[aã]o existe|n[aã]o encontrad|n[aã]o reconhec/i],
    ['sem-login', /entre na conta|login|sess/i]
  ];

  function normalizarCupom(c) {
    var s = String(c == null ? '' : c).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return s.length >= 4 && s.length <= 24 ? s : '';
  }

  function classificarCupom(msg) {
    var i;
    for (i = 0; i < CUPOM_REGRAS.length; i++) if (CUPOM_REGRAS[i][1].test(msg)) return CUPOM_REGRAS[i][0];
    return 'erro';
  }

  /** códigos já anotados para esta conta (chave: e-mail), lidos do próprio registro */
  function cuponsDoRegistro(email) {
    try {
      var registros = JSON.parse(localStorage.getItem('vi_auditoria') || '[]');
      var achou = registros.find(function (x) { return x && x.email === email; });
      if (achou && achou.cupons && typeof achou.cupons === 'object') return achou.cupons;
    } catch (e) {}
    return {};
  }

  /**
   * Tenta os cupons da lista que ainda não foram resgatados com sucesso nesta conta.
   * Devolve o mapa completo (código → {r, msg, em}) para guardar no registro.
   */
  async function resgatarCupons(V, lista, jaFeitos) {
    var feitos = Object.assign({}, jaFeitos || {}), tentados = 0, novos = 0, i, code, erro, r;
    for (i = 0; i < lista.length; i++) {
      code = normalizarCupom(lista[i]);
      if (!code) continue;
      if (feitos[code] && feitos[code].r === 'ok') continue;
      tentados += 1;
      erro = null;
      try { await V.mkCall('code', { code: code }); } catch (e) { erro = (e && e.message) || String(e); }
      r = erro ? classificarCupom(erro) : 'ok';
      feitos[code] = { r: r, msg: erro ? String(erro).slice(0, 140) : null, em: Date.now() };
      if (r === 'ok') novos += 1;
      out('cupom ' + code + ': ' + (r === 'ok' ? 'aceito' : r + (erro ? ' (' + erro + ')' : '')));
      await wait(600);
    }
    return { cupons: feitos, tentados: tentados, novos: novos };
  }

  function salvarRegistro(c, dados) {
    var registros = JSON.parse(localStorage.getItem('vi_auditoria') || '[]');
    var pos = registros.findIndex(function (x) { return x.email === c.email; });
    var registro = Object.assign(pos >= 0 ? registros[pos] : {}, c, dados, { atualizadoEm: Date.now() });
    if (pos >= 0) registros[pos] = registro; else registros.push(registro);
    localStorage.setItem('vi_auditoria', JSON.stringify(registros));
    return registro;
  }

  var wait = function (m) { return new Promise(function (z) { setTimeout(z, m); }); };
  function P(l) { console.log('[VI aud]', l); }
  function out(l) { saida.unshift(l); if (saida.length > 250) saida.pop(); var o = document.getElementById('viAudOut'); if (o) o.textContent = saida.join('\n'); P(l); }
  function marLoad() { try { MAR = Object.assign(MAR, JSON.parse(localStorage.getItem('vi_mar') || '{}')); } catch (e) {} }
  function marSave() { try { localStorage.setItem('vi_mar', JSON.stringify(MAR)); } catch (e) {} }

  /* ---------- painel ---------- */
  function painel() {
    var d = document.getElementById('viAud');
    if (!d) {
      d = document.createElement('div'); d.id = 'viAud';
      d.style.cssText = 'position:fixed;left:8px;top:120px;z-index:99997;background:rgba(8,10,18,.96);color:#ddd;font:11px/1.35 monospace;padding:0 0 8px;border:1px solid #445;border-radius:8px;width:344px;max-height:76vh;overflow:auto';
      document.body.appendChild(d);
    }
    var boas = [], contas = [];
    try { boas = JSON.parse(localStorage.getItem('vi_boas') || '[]'); } catch (e) {}
    try { contas = JSON.parse(localStorage.getItem('vi_contas') || '[]'); } catch (e) {}
    d.innerHTML = '<div id="viAudBar" style="padding:6px 9px;background:rgba(255,255,255,.05);border-bottom:1px solid #334;cursor:move;user-select:none"><b style="color:#8ff">⠿ Auditor v5 · maratona</b></div>'
      + '<div style="padding:0 9px">'
      + '<div style="color:#889;margin:3px 0">cupons (um por linha)</div>'
      + '<textarea id="viAudCodes" style="width:100%;height:50px;background:#141a26;color:#fff;border:1px solid #456;font:10px monospace">' + (cfg.codes || '').replace(/</g, '&lt;') + '</textarea>'
      + '<div style="margin:4px 0">contas por maratona: <b>4</b>'
      + ' intervalo <input id="viAudGap" type="number" value="' + L.gap + '" style="width:44px;background:#1b2030;color:#fff;border:1px solid #456">s</div>'
      + '<div style="margin:4px 0"><button id="viAudGo">Resgatar + avaliar (conta atual)</button></div>'
      + '<div style="margin:4px 0"><button id="viAudMar" style="background:#7a2b2b;color:#fff">MARATONA</button> <button id="viAudStop">parar</button> <button id="viAudOut2">sair da conta</button></div>'
      + '<div style="color:#9f9">contas: ' + contas.length + ' · boas: <b>' + boas.length + '</b> <button id="viAudCopy">copiar boas</button></div>'
      + '<div><button id="viAudExport">baixar auditoria JSON</button> <button id="viAudCopyAll">copiar auditoria</button></div>'
      + '<div id="viAudOut" style="white-space:pre-wrap;color:#9f9;max-height:30vh;overflow:auto;margin-top:4px">' + saida.join('\n') + '</div></div>';
    d.style.display = 'block';
    arrastar(d, document.getElementById('viAudBar'));
    document.getElementById('viAudExport').onclick = function () {
      try {
        var raw = localStorage.getItem('vi_auditoria') || '[]';
        var url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
        var a = document.createElement('a'); a.href = url; a.download = 'valor-auditoria.json'; a.click();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        out('Auditoria exportada; o arquivo contém senhas.');
      } catch (e) { out('Falha ao exportar: ' + e.message); }
    };
    document.getElementById('viAudCopyAll').onclick = async function () {
      try { await navigator.clipboard.writeText(localStorage.getItem('vi_auditoria') || '[]'); out('Auditoria copiada; contém senhas.'); }
      catch (e) { out('Falha ao copiar: ' + e.message); }
    };
    document.getElementById('viAudGo').onclick = function () { lerUI(); pipeline(null); };
    document.getElementById('viAudMar').onclick = maratona;
    document.getElementById('viAudStop').onclick = function () { MAR.ativo = 0; marSave(); out('maratona PARADA'); };
    document.getElementById('viAudOut2').onclick = function () { sair().then(function (ok) { out(ok ? 'saí da conta' : 'não consegui sair'); }); };
    document.getElementById('viAudCopy').onclick = function () {
      var b = []; try { b = JSON.parse(localStorage.getItem('vi_boas') || '[]'); } catch (e) {}
      var txt = b.map(function (x) {
        var c = x.contagens || {}, su = c.supremos || {}, mi = c.miticos || {};
        var n = function (v) { return v == null ? '?' : v; };
        return x.email + ' | ' + x.pw + ' | ' + x.nick + ' | ' + x.uid
          + ' | supremo ' + n(su.herois) + ' herói(s)/' + n(su.itens) + ' item(ns)'
          + ' | mítico ' + n(mi.herois) + '/' + n(mi.itens)
          + ' | heróis: ' + (x.herois || []).map(function (h) { return (h.nome || '?') + ' ' + (h.raridade || '') + ' ' + (h.poder || '?'); }).join('; ');
      }).join('\n');
      try { navigator.clipboard.writeText(txt); out('copiado: ' + b.length); } catch (e) { out(txt); }
    };
  }
  /* Quando o launcher injeta o script, o painel nasce fechado: vira um botãozinho
     no canto, para não tampar o jogo. */
  function botaoMini() {
    if (document.getElementById('viAudMini')) return;
    var b = document.createElement('button');
    b.id = 'viAudMini';
    b.type = 'button';
    b.textContent = 'auditor';
    b.title = 'Abrir/fechar o painel do auditor';
    b.style.cssText = 'position:fixed;left:8px;top:96px;z-index:99998;background:rgba(8,10,18,.9);color:#8ff;border:1px solid #456;border-radius:6px;font:11px monospace;padding:4px 8px;cursor:pointer';
    b.onclick = function () {
      var d = document.getElementById('viAud');
      if (d && d.style.display !== 'none') { d.style.display = 'none'; b.textContent = 'auditor'; return; }
      painel();
      b.textContent = 'fechar';
    };
    document.body.appendChild(b);
  }

  function arrastar(d, barra) {
    barra.addEventListener('mousedown', function (ev) {
      ev.preventDefault();
      var r = d.getBoundingClientRect(), ox = ev.clientX - r.left, oy = ev.clientY - r.top;
      d.style.right = 'auto'; d.style.bottom = 'auto';
      function mov(e2) { d.style.left = Math.max(0, Math.min(innerWidth - 120, e2.clientX - ox)) + 'px'; d.style.top = Math.max(0, Math.min(innerHeight - 40, e2.clientY - oy)) + 'px'; }
      function fim() { document.removeEventListener('mousemove', mov); document.removeEventListener('mouseup', fim); }
      document.addEventListener('mousemove', mov); document.addEventListener('mouseup', fim);
    });
  }
  function lerUI() {
    var t = document.getElementById('viAudCodes'), n = document.getElementById('viAudN'), g = document.getElementById('viAudGap');
    if (t) { cfg.codes = t.value; try { localStorage.setItem('vi_codes', cfg.codes); } catch (e) {} }
    L.n = 4;
    if (g) L.gap = Math.max(5, Math.min(600, parseInt(g.value, 10) || 15));
  }

  /* ---------- utilidades ---------- */
  function esperar(fn, ms) {
    return new Promise(function (res) {
      var t0 = Date.now();
      (function tick() {
        var v = null; try { v = fn(); } catch (e) {}
        if (v) return res(v);
        if (Date.now() - t0 > ms) return res(null);
        setTimeout(tick, 300);
      })();
    });
  }
  /* ---------- regras de nick do próprio jogo (c0_00_util) ---------- */
  var NICK_BAN = 'nazi,hitler,heil,fuhrer,fuher,gestapo,suastica,swastika,holocaust,auschwitz,kukluxklan,kukluxkan,whitepower,whitepride,racapura,racaariana,arianismo,supremacis,skinhead,fascis,mussolini,stalin,pinochet,osama,binladen,alqaeda,taliban,estadoislamico,terroris,jihad,genocid,limpezaetnica,columbine,massacredeescola,macaco,macaca,crioulo,tiziu,senzala,escravo,escrava,nigger,nigga,chingchong,xingling,kike,neguinho,viado,viadinh,viadao,veado,bichona,baitola,boiola,sapatao,sapatona,traveco,travecao,traveca,faggot,tranny,shemale,dyke,maricas,mariquinha,mulherzinha,curagay,feminazi,misogin,retardad,mongoloide,aleijad,retard,debiloide,estupr,pedofil,pedobear,zoofil,necrofil,incest,abusador,traficante,cocaina,comandovermelho,milicia,suicid,lula,lulinha,lulista,petista,petralha,petismo,bolsonar,bolsominion,bolsolixo,bozo,dilma,micheltemer,aecio,haddad,alckmin,xandao,alexandremoraes,boulos,janja,cirogomes,marinasilva,trump,biden,kamala,obama,putin,zelensk,chavez,guevara,netanyahu,hezbollah,kimjong,lenin,marx,comunis,comuna,socialis,capitalis,anarquis,esquerdis,esquerdopata,esquerdalha,direitis,direitopata,direitalha,patriota,intervenc,ditadura,golpista,golpemilitar,presidente,deputad,senador,vereador,governador,ministro,eleica,eleico,eleitor,impeachment,politic,stfcorrupto,corrupto,deus,jesus,jesuscristo,anticristo,cristao,cristianis,catolic,evangelic,crente,igreja,biblia,biblic,pastor,padre,papafrancisco,vaticano,gospel,aleluia,allah,maome,islam,muculman,judeu,judia,judaism,rabino,sinagoga,budis,buda,hindu,krishna,shiva,umbanda,candomble,macumb,orixa,iemanja,oxala,xango,espirita,espiritis,kardec,satan,lucifer,ateism,religia,religio,caralh,porra,buceta,boceta,xoxota,xereca,piroca,punheta,siririca,foder,fuder,fodase,arrombad,cuzao,cuzinho,vadia,vagabund,putaria,puteiro,putinha,putona,filhodaputa,filhadaputa,merda,bosta,sexo,porno,xvideo,pornhub,hentai,penis,vagina,fuck,shit,bitch,cunt,pussy,whore,slut,asshole,admin,moderador,moderacao,suporte,valoridle,anthropic,staff,oficial,gamemaster'.split(',');
  var NICK_BAN_WORD = 'pt,pl,psol,psdb,mdb,pcdob,pdt,psb,pstu,pco,stf,mbl,temer,urna,maduro,fidel,hamas,isis,mito,pcc,cv,pedo,cristo,crista,exu,amem,ateu,puta,cu,fdp,vsf,tnc,pqp,rola,pica,fag,bicha,mod,gm,adm'.split(',');
  var NICK_BAN_RAW = '1488,14words,666,ai5,8dejaneiro'.split(',');
  var NICK_OK = ["adeus", "enviad", "desviad", "celula", "pilula", "compadre", "budapest", "comput", "disput", "reput", "chamas", "matador", "melodios"];
  var NICK_ALVO = ["gay", "lgbt", "trans", "travesti", "lesbica", "negro", "negra", "preto", "preta", "judeu", "nordestin", "baiano", "paraiba", "mulher", "indio", "indigena", "cigano", "imigrante", "haitian", "venezuelan", "deficiente", "autista", "pobre", "gorda", "gordo"];
  var NICK_HOSTIL = ["mata", "morte", "morra", "odeio", "odio", "anti", "fora", "lixo", "nojo", "extermin", "queima", "enforca", "surra"];
  var NICK_RESERVADO = ['tixinha', 'tixa'];
  function nickDobra(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function nickRepete(t) { return t.replace(/(.)\1+/g, '$1'); }
  function nickPalavras(t) { var m = String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])|[0-9]+/g) || []; return m.map(function (x) { return x.toLowerCase(); }); }
  function nickFormas(t) {
    var e = nickDobra(t);
    var conv = function (a, el) { return a.replace(/0/g, 'o').replace(/1/g, el).replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/8/g, 'b').replace(/9/g, 'g').replace(/[^a-z]/g, ''); };
    var ok = function (a) { return NICK_OK.reduce(function (acc, w) { return acc.split(w).join('#'); }, a); };
    return ['i', 'l'].map(function (el) { var n = conv(e, el); return { s: ok(n), c: ok(n.replace(/(.)\1+/g, '$1')) }; });
  }
  function nickBloqueado(t) {
    var f = nickFormas(t);
    var i;
    var cru = nickDobra(t);
    for (i = 0; i < NICK_BAN_RAW.length; i++) if (cru.indexOf(NICK_BAN_RAW[i]) >= 0) return 'reservado';
    for (i = 0; i < NICK_BAN.length; i++) {
      var w = NICK_BAN[i], rep = nickRepete(w);
      if (f.some(function (x) { return x.s.indexOf(w) >= 0 || (rep.length >= 5 && x.c.indexOf(rep) >= 0); })) return 'bloqueado';
    }
    var pal = nickPalavras(t), base = f[0].s;
    for (i = 0; i < NICK_BAN_WORD.length; i++) if (pal.indexOf(NICK_BAN_WORD[i]) >= 0 || base === NICK_BAN_WORD[i]) return 'bloqueado';
    if (f.some(function (x) { return NICK_ALVO.some(function (a) { return x.s.indexOf(a) >= 0; }) && NICK_HOSTIL.some(function (h) { return x.s.indexOf(h) >= 0; }); })) return 'bloqueado';
    if (f.some(function (x) { return NICK_RESERVADO.some(function (r) { return x.s.indexOf(r) >= 0 || x.c.indexOf(nickRepete(r)) >= 0; }); })) return 'reservado';
    return '';
  }
  function nickValido(t) {
    t = String(t || '').trim();
    if (t.length < 3 || t.length > 16) return false;
    if (!/^[A-Za-z0-9_]{3,16}$/.test(t)) return false;
    if (!/^[a-z0-9_]+$/.test(nickDobra(t))) return false;
    return !nickBloqueado(t);
  }
  var MMO_A = ['Shadow','Night','Dark','Storm','Frost','Blaze','Flame','Dragon','Wolf','Fox','Eagle','Raven','Falcon','Viper','Cobra','Tiger','Lion','Hawk','Phoenix','Thunder','Iron','Steel','Gold','Silver','Ghost','Spirit','Knight','Warrior','Archer','Mage','Wizard','Ninja','Samurai','Viking','Titan','Legend','Hero','King','Prince','Rogue','Ranger','Paladin','Druid','Guardian','Sentinel','Blade','Arrow','Hammer','Shield','Comet','Nova','Meteor','Star','Moon','Sky','Cloud','River','Ocean','Wave','Ice','Snow','Wind','Fire','Stone','Thorn','Rose','Lotus','Jade','Onyx','Amber','Ruby','Crimson','Azure','Violet','Aura','Mystic','Rune','Spell','Witch','Alchemist','Trader','Lobo','Sombra','Guerreiro','Mago','Cacador','Lenda','Trovao','Raio','Pedra','Ferro','Fantasma','Fera','Anjo','Dragao','Pirata','Vigia','Serpente','Lince','Urso','Corvo','Escudeiro','Templario','Necro','Feiticeiro','Andarilho','Mercador','Capitao','Almirante','Barone'];
  var MMO_B = ['Slayer','Hunter','Master','Lord','Sniper','Rider','Walker','Runner','Fang','Claw','Wing','Bolt','Flare','Shade','Soul','Heart','Eye','Fist','Bow','Axe','Guard','Seeker','Keeper','Breaker','Bringer','Bane','Craft','Strike','Dash','Rush','Pulse','Drift','Wander','Roam','Quest','Saga','Tale','Code','Pixel','Byte','Nerd','Gamer','Player','Seer','Oracle','Nomad','Knight','Warrior','Blade','Storm','Spirit','Shadow','Fury','Glory','Prime','Zero','Omega','Sigma','Alpha','Delta','Turbo','Fenix','Titan'];
  function acaso(n) { var r = new Uint32Array(1); crypto.getRandomValues(r); return r[0] % n; }
  function ficha(n) { var chars = 'abcdefghijklmnopqrstuvwxyz0123456789', out = ''; while (n--) out += chars[acaso(chars.length)]; return out; }
  function digitos(n) { var t = ''; while (n--) t += String(acaso(10)); return t; }
  function leet(t) { return t.replace(/o/g, '0').replace(/a/g, '4').replace(/e/g, '3').replace(/i/g, '1').replace(/s/g, '5'); }
  function justa(t) {
    if (t.length > 16) t = t.slice(0, 16);
    if (t.length < 3) t = (t + ficha(3)).slice(0, 3);
    return t;
  }
  function criaNick(a, b) {
    var formas = [
      function () { return a + b; },
      function () { return a + b + digitos(acaso(2) ? 2 : 3); },
      function () { return digitos(2) + a + b; },
      function () { return 'xX' + a + b.slice(0, 6) + 'Xx'; },
      function () { return a + '_' + b; },
      function () { return leet(a) + leet(b).slice(0, 5); },
      function () { return (a + b).toUpperCase(); },
      function () { return 'The' + a + b.slice(0, 4); },
      function () { return 'Mr' + a + 'X' + b; },
      function () { return a + 'z' + b + digitos(2); },
      function () { return 'X_' + a + '_X'; },
      function () { return a.toLowerCase() + '_' + b.toLowerCase(); },
      function () { return a + 'Do' + b.slice(0, 5); },
      function () { return 'Sr' + a + digitos(2); },
      function () { return 'o' + a + b.slice(0, 5) + digitos(1); },
      function () { return b + a.slice(0, 6); }
    ];
    return justa(formas[acaso(formas.length)]());
  }
  function gerar() {
    var a = MMO_A[acaso(MMO_A.length)], b = MMO_B[acaso(MMO_B.length)], nick = '', t;
    for (t = 0; t < 120; t++) {
      a = MMO_A[acaso(MMO_A.length)]; b = MMO_B[acaso(MMO_B.length)];
      nick = criaNick(a, b);
      if (nickValido(nick)) break;
    }
    if (!nickValido(nick)) { do { nick = 'Jogador' + digitos(4); } while (!nickValido(nick)); }
    var email = (a + '.' + b + '.' + ficha(8)).toLowerCase().replace(/[^a-z0-9.]/g, '') + '@' + DOM;
    return { email: email, pw: ficha(8) + 'V9' + ficha(8), nick: nick };
  }

  function set(el, v) { if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
  function erroForm() {
    var e = document.querySelector('.ti-msg, .ti-note, form[data-f="signup"] .ti-err');
    var t = e && e.textContent ? e.textContent.replace(/\s+/g, ' ').trim() : '';
    return t && t.length > 8 ? t.slice(0, 120) : '';
  }

  /* ==========================================================================
     LEITURA DIRETA DO SAVE DO JOGO (não depende de nenhuma API em window)
     --------------------------------------------------------------------------
     O jogo não expõe `window.__VI` (nem nada equivalente): descobri conferindo a
     página, onde `typeof window.__VI === 'undefined'` e o bundle não tem uma única
     ocorrência de `__VI`. O que existe é o estado persistido:
       localStorage['valor-idle-save-v1:<uid>']  → save completo da conta
       localStorage['rkAt_<uid>']                → token do servidor ("rk")
     No save:
       heroes[] → { a: índice em AGENTES, r: raridade, lv, b: [6 atributos base
                   na ordem de STATS], eq: { slot: idDoItem }, id }
       items[]  → { id, nm: nome, s: slot, r: raridade, st: { atk, def, … }, eq, rf? }
     O potencial é a fórmula do próprio jogo (heroPot):
       100 × Σ peso[papel][atributo] × min(1, base/cap(raridade)) / Σ peso[papel]
     ========================================================================== */
  var AGENTES = [
    ['Isa', 'healer'], ['Mirelle', 'healer'], ['Raga', 'dps'], ['Rey', 'dps'], ['Aeron', 'dps'],
    ['Brax', 'tank'], ['Kael', 'tank'], ['Thorum', 'tank'], ['Elyon', 'buffer'], ['Seraphine', 'buffer'],
    ['Corrupt', 'debuffer'], ['Karen', 'debuffer'], ['Koda', 'debuffer'], ['Naja', 'dps']
  ];
  var PESOS_PAPEL = {
    tank: { atk: 0.6, def: 2.2, as: 0.8, ms: 0.4, crit: 0.5, sup: 0.4 },
    dps: { atk: 2.2, def: 0.5, as: 1.4, ms: 0.4, crit: 1.4, sup: 0.1 },
    healer: { atk: 0.3, def: 1, as: 0.8, ms: 0.3, crit: 0.3, sup: 2.4 },
    buffer: { atk: 0.6, def: 0.9, as: 1, ms: 0.3, crit: 0.6, sup: 2 },
    debuffer: { atk: 0.6, def: 0.9, as: 1, ms: 0.3, crit: 0.6, sup: 2 }
  };
  var CAP_RARIDADE = [60, 70, 80, 90, 100, 100, 100];
  var PRINCIPAL_DO_PAPEL = { tank: 'def', dps: 'atk', healer: 'sup', buffer: 'sup', debuffer: 'sup' };
  var FAIXAS_POTENCIAL = [[98, 'Perfeito'], [90, 'Fenomenal'], [75, 'Excelente'], [60, 'Ótimo'], [40, 'Bom'], [0, 'Fraco']];
  var ATRIBUTO_ROTULO = { atk: 'Ataque', def: 'Defesa', as: 'Vel. Ataque', ms: 'Movimento', crit: 'Crítico', sup: 'Suporte' };
  var ATRIBUTO_CURTO = { atk: 'ATQ', def: 'DEF', as: 'VAT', ms: 'VMO', crit: 'CRT', sup: 'SUP' };

  /** todos os saves presentes nesta aba (o mais recente primeiro) */
  function lerSaves() {
    var achados = [], i, chave, m, bruto, uid;
    for (i = 0; i < localStorage.length; i++) {
      chave = localStorage.key(i) || '';
      m = /^valor-idle-save-v1:([^:]+)$/.exec(chave);
      if (!m) continue;
      uid = m[1];
      try { bruto = JSON.parse(localStorage.getItem(chave) || 'null'); } catch (e) { bruto = null; }
      if (!bruto || typeof bruto !== 'object') continue;
      achados.push({
        uid: uid,
        save: bruto,
        token: !!localStorage.getItem('rkAt_' + uid),
        em: Number(bruto.savedAt) || 0
      });
    }
    achados.sort(function (a, b) { return b.em - a.em; });
    return achados;
  }

  /** sessão desta aba: o uid do save mais recente (+ se tem token do servidor) */
  function sessaoDaAba() {
    var lista = lerSaves();
    if (!lista.length) return null;
    return { uid: lista[0].uid, token: lista[0].token, quantosSaves: lista.length, salvosEm: lista[0].em };
  }

  function papelDoHeroi(h) {
    var ag = AGENTES[h.a | 0];
    return ag ? ag[1] : '';
  }

  function faixaDePotencial(p) {
    for (var i = 0; i < FAIXAS_POTENCIAL.length; i++) if (p >= FAIXAS_POTENCIAL[i][0]) return FAIXAS_POTENCIAL[i][1];
    return '';
  }

  /** o mesmo cálculo de potencial do jogo (heroPot), a partir dos atributos base */
  function potencialDoHeroi(h) {
    var papel = papelDoHeroi(h);
    var pesos = PESOS_PAPEL[papel];
    if (!pesos) return null;
    var cap = CAP_RARIDADE[h.r | 0] || 100;
    var soma = 0, total = 0, i, chave, valor;
    for (i = 0; i < STATS.length; i++) {
      chave = STATS[i];
      valor = Number(h.b && h.b[i]) || 0;
      soma += pesos[chave] * Math.min(1, valor / cap);
      total += pesos[chave];
    }
    return total ? Math.round((100 * soma) / total) : null;
  }

  function atributosDoHeroi(h) {
    var papel = papelDoHeroi(h);
    var principal = PRINCIPAL_DO_PAPEL[papel] || '';
    var out = {}, i, chave, valor;
    for (i = 0; i < STATS.length; i++) {
      chave = STATS[i];
      valor = Number(h.b && h.b[i]);
      out[chave] = {
        rotulo: ATRIBUTO_ROTULO[chave],
        curto: ATRIBUTO_CURTO[chave],
        valor: isFinite(valor) ? valor : null,
        itens: null,
        principal: chave === principal
      };
    }
    return out;
  }

  /** nome do herói que está usando o item (o save guarda eq: { slot: idDoItem }) */
  function heroiQueUsa(heroisBrutos, idItem) {
    for (var i = 0; i < heroisBrutos.length; i++) {
      var eq = heroisBrutos[i] && heroisBrutos[i].eq;
      if (!eq) continue;
      for (var slot in eq) if (String(eq[slot]) === String(idItem)) return heroisBrutos[i];
    }
    return null;
  }

  /**
   * Auditoria lida do save: heróis (com os 6 atributos e o potencial) e itens
   * míticos/supremos, contagens e capacidades. Sem depender da UI nem de API.
   */
  function auditarDoSave(uidPedido) {
    var lista = lerSaves();
    if (!lista.length) return null;
    var escolhido = lista[0], i;
    if (uidPedido) for (i = 0; i < lista.length; i++) if (lista[i].uid === uidPedido) { escolhido = lista[i]; break; }

    var save = escolhido.save;
    var heroisBrutos = Array.isArray(save.heroes) ? save.heroes : [];
    var itensBrutos = Array.isArray(save.items) ? save.items : [];
    var porId = {};
    for (i = 0; i < itensBrutos.length; i++) {
      var it = itensBrutos[i];
      if (it && it.id != null) porId[String(it.id)] = it;
    }

    var herois = [], h, ag;
    for (i = 0; i < heroisBrutos.length; i++) {
      h = heroisBrutos[i];
      if (!h) continue;
      ag = AGENTES[h.a | 0] || ['Herói ' + (h.a | 0), ''];
      var pot = potencialDoHeroi(h);
      var equipados = [];
      for (var slot in (h.eq || {})) {
        var usado = porId[String(h.eq[slot])];
        if (usado && (usado.r | 0) >= 5) equipados.push(usado.nm || ('item ' + usado.id));
      }
      herois.push({
        id: h.id,
        nome: ag[0],
        papel: ag[1],
        r: h.r | 0,
        raridade: RN[h.r | 0] || '',
        nivel: h.lv | 0,
        potencial: pot,
        potencialFaixa: pot == null ? '' : faixaDePotencial(pot),
        atributos: atributosDoHeroi(h),
        equipados: equipados,
        fonte: 'save do jogo'
      });
    }

    var itens = [];
    for (i = 0; i < itensBrutos.length; i++) {
      var item = itensBrutos[i];
      if (!item || (item.r | 0) < 5) continue;
      var dono = heroiQueUsa(heroisBrutos, item.id);
      var linhas = [];
      for (var chave in (item.st || {})) {
        if (!Object.prototype.hasOwnProperty.call(item.st, chave)) continue;
        var valorStat = Number(item.st[chave]) || 0;
        linhas.push({ valor: '+' + valorStat, texto: '+' + valorStat + ' ' + (ATRIBUTO_ROTULO[chave] || chave) });
      }
      itens.push({
        id: item.id,
        nome: item.nm || ('item ' + item.id),
        slot: item.s || '',
        r: item.r | 0,
        raridade: RN[item.r | 0] || '',
        refino: Number(item.rf) || 0,
        conjunto: item.set || '',
        bloqueado: !!item.lk,
        equipadoEm: dono ? ((AGENTES[dono.a | 0] || ['', ''])[0] + ' · ' + item.s) : '',
        linhas: linhas,
        st: item.st || {},
        fonte: 'save do jogo'
      });
    }

    var miticos = { itens: 0, herois: 0, total: 0 };
    var supremos = { itens: 0, herois: 0, total: 0 };
    for (i = 0; i < itens.length; i++) {
      if (itens[i].r === 6) supremos.itens += 1;
      else if (itens[i].r === 5) miticos.itens += 1;
    }
    for (i = 0; i < herois.length; i++) {
      if (herois[i].r === 6) supremos.herois += 1;
      else if (herois[i].r === 5) miticos.herois += 1;
    }
    miticos.total = miticos.itens + miticos.herois;
    supremos.total = supremos.itens + supremos.herois;

    return {
      uid: escolhido.uid,
      nome: String(save.nick || save.name || (save.prof && (save.prof.nick || save.prof.name)) || ''),
      tokenServidor: escolhido.token,
      fonte: 'save do jogo',
      contagens: { fonte: 'save do jogo', miticos: miticos, supremos: supremos },
      herois: herois,
      itens: itens,
      itensInventario: itensBrutos.length,
      heroisTotal: heroisBrutos.length,
      capacidades: { herois: save.heroCap || null, itens: save.invCap || null },
      equipe: Array.isArray(save.party) ? save.party.slice(0, 12) : [],
      criada: Number(save.created) || null,
      salvoEm: Number(save.savedAt) || null,
      vistoEm: Number(save.lastSeen) || null,
      baús: save.stats ? {
        abertos: Number(save.stats.opened) || 0,
        criticos: Number(save.stats.crits) || 0,
        monstros: Number(save.stats.kills) || 0,
        chefes: Number(save.stats.bosses) || 0,
        tempo: Number(save.stats.play) || null
      } : null
    };
  }

  /* ---------- leitura do card do herói (nome, raridade, Poder, Potencial) ---------- */
  var SUFIXOS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
  function numeroBR(texto) {
    var m = /^(\d+(?:\.\d+)?(?:,\d+)?)([A-Za-z]*)$/.exec(String(texto || '').replace(/[\s\u00a0]/g, ''));
    if (!m) return null;
    var base = Number(m[1].replace(/\./g, '').replace(',', '.'));
    if (!isFinite(base)) return null;
    var i = SUFIXOS.indexOf(m[2]);
    if (m[2] && i < 0) return null;
    return { valor: Math.round(base * Math.pow(1000, i)), exato: !m[2] };
  }
  /* ---------- os 6 atributos do herói ----------
     O detalhe do herói (já aberto na aba) monta, dentro de <ul class="agd-stats">,
     um <li data-tip="atk|def|as|ms|crit|sup"> por atributo:
       <li class="main" data-tip="atk"><b>49<small>+7</small></b></li>
     O valor total fica no <b> (antes do <small>) e o que vem dos itens no <small>. */
  var ATRIBUTOS_6 = [
    ['atk', 'Ataque'],
    ['as', 'Vel. Ataque'],
    ['crit', 'Crítico'],
    ['def', 'Defesa'],
    ['ms', 'Movimento'],
    ['sup', 'Suporte']
  ];

  function numeroDeStat(texto) {
    var s = String(texto == null ? '' : texto).replace(/[\s\u00a0]/g, '');
    if (!s) return null;
    var mult = 1;
    if (/[Kk]$/.test(s)) { mult = 1e3; s = s.slice(0, -1); }
    else if (/[Mm]$/.test(s)) { mult = 1e6; s = s.slice(0, -1); }
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');   // 1.234,5 (pt-BR)
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');      // 1.234 (milhar)
    var v = Number(s.replace(/[^0-9.\-]/g, ''));
    return isFinite(v) ? Math.round(v * mult * 100) / 100 : null;
  }

  function lerAtributos() {
    var lis = document.querySelectorAll('ul.agd-stats li'), i, j;
    var out = {}, conta = 0;
    for (i = 0; i < lis.length; i++) {
      var li = lis[i];
      var chave = (li.dataset && li.dataset.tip) || (li.getAttribute && li.getAttribute('data-tip')) || '';
      var rotulo = null;
      for (j = 0; j < ATRIBUTOS_6.length; j++) if (ATRIBUTOS_6[j][0] === chave) rotulo = ATRIBUTOS_6[j][1];
      if (!rotulo) continue;
      var total = li.querySelector('b');
      var bonus = li.querySelector('small');
      var bruto = total && total.childNodes && total.childNodes[0] ? total.childNodes[0].nodeValue : (total ? total.textContent : null);
      out[chave] = {
        rotulo: rotulo,
        valor: numeroDeStat(bruto),
        itens: bonus ? numeroDeStat(bonus.textContent) : null,
        principal: !!(li.classList && li.classList.contains('main'))
      };
      conta += 1;
    }
    return conta ? out : null;
  }

  async function coletarHerois(V, mitPerfil, supPerfil) {
    var S = V.S && V.S();
    var todos = (S && S.heroes ? S.heroes : []).filter(function (h) { return (h.r | 0) >= 5; });
    var n5 = todos.filter(function (h) { return (h.r | 0) === 5; }).length;
    var n6 = todos.filter(function (h) { return (h.r | 0) === 6; }).length;
    var temPerfil = mitPerfil && mitPerfil.h >= 0 && supPerfil && supPerfil.h >= 0;
    var divergencia = (temPerfil && (n5 !== mitPerfil.h || n6 !== supPerfil.h))
      ? 'perfil: mítico ' + mitPerfil.h + ' herói(s), supremo ' + supPerfil.h + '; estado local: ' + n5 + ' e ' + n6
      : null;
    if (!todos.length) return { lista: [], divergencia: divergencia };
    /* Aba Heróis: os cards (.agc na reserva, .tmc na equipe) e o painel de detalhes ficam
       na mesma aba; clicar no card seleciona o herói e o detalhe mostra Poder e Potencial. */
    var aba = document.querySelector('#tabs [data-tab="agentes"]');
    if (aba) { aba.click(); await wait(1500); }
    var lista = [], k;
    for (k = 0; k < todos.length; k++) {
      var id = todos[k].id, r = todos[k].r | 0, lv = todos[k].lv | 0;
      var card = await esperar(function () {
        return document.querySelector('.agc[data-id="' + id + '"], .tmc[data-id="' + id + '"]');
      }, 6000);
      if (!card) { lista.push({ id: id, r: r, raridade: RN[r], nivel: lv, erro: 'card do herói não encontrado' }); continue; }
      var txt = function (sel) { var el = card.querySelector(sel); return el ? el.textContent.replace(/\s+/g, ' ').trim() : null; };
      var nomeCard = txt('.nm') || txt('.tmc-n');
      var poderCard = txt('.agc-pw') || txt('.tmc-i b');
      var potCard = txt('.agc-pot');
      card.click();
      var kpi = await esperar(function () { return document.querySelector('[data-tip="pow:' + id + '"] .kn'); }, 6000);
      if (!kpi) {
        var pc = numeroBR(poderCard);
        lista.push({
          id: id, r: r, raridade: RN[r], nivel: lv,
          nome: nomeCard || '', poder: poderCard || null,
          poderNumero: pc ? pc.valor : null,
          poderAproximado: pc ? !pc.exato : null,
          potencial: potCard ? Number(potCard) : null, atributos: null, fonte: 'card',
          erro: 'detalhe do herói não abriu'
        });
        continue;
      }
      var det = document.querySelector('.agd-info h2');
      var chip = document.querySelector('.agd-info .agd-chip');
      var pot = document.querySelector('[data-tip="pot:' + id + '"] .kn');
      var faixa = document.querySelector('[data-tip="pot:' + id + '"] .kt');
      var poder = numeroBR(kpi.textContent);
      lista.push({
        id: id,
        nome: (det && det.textContent.replace(/\s+/g, ' ').trim()) || nomeCard || '',
        raridade: (chip && chip.textContent.trim()) || RN[r],
        r: r,
        nivel: lv,
        poder: kpi.textContent.replace(/\s+/g, ' ').trim(),
        poderNumero: poder ? poder.valor : null,
        poderAproximado: poder ? !poder.exato : null,
        potencial: pot ? Number(pot.textContent.trim()) : null,
        potencialFaixa: faixa ? faixa.textContent.trim() : '',
        atributos: lerAtributos(),
        fonte: 'detalhe do herói'
      });
      await wait(350);
    }
    return { lista: lista, divergencia: divergencia };
  }

  function porTexto(sel, re) {
    var els = document.querySelectorAll(sel), i;
    for (i = 0; i < els.length; i++) {
      var t = (els[i].textContent || '').replace(/\s+/g, ' ').trim();
      if (re.test(t)) return els[i];
    }
    return null;
  }

  /* ---------- SAIR DA CONTA (perfil → SDK → reload) ---------- */
  async function sair() {
    var V = window.__VI;
    try {                                   /* 1) aba de perfil e botão por texto */
      var aba = porTexto('#tabs > *, nav > *, .tabs > *, [role="tablist"] > *', /^perfil|^conta|^jogador/i);
      if (aba) { aba.click(); await wait(900); }
      var btn = porTexto('button, a, [data-act]', /sair da conta|desconectar|^sair$|trocar de conta/i);
      if (btn) { out('cliquei "' + (btn.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 22) + '"'); btn.click(); await wait(1800); }
    } catch (e) { P('perfil: ' + (e && e.message)); }
    if (!(V && V.ACCT().user)) return true;
    try {                                   /* 2) SDK */
      var fb = V && V.ACCT && V.ACCT().fb;
      if (fb && fb.auth && fb.au) await fb.auth.signOut(fb.au);
    } catch (e) { P('signOut: ' + (e && e.message)); }
    await wait(1200);
    return !(window.__VI && window.__VI.ACCT().user);
  }
  async function sairOuRecarregar() {
    if (await sair()) { MAR.sairTry = 0; marSave(); return true; }
    MAR.sairTry = (MAR.sairTry || 0) + 1;
    marSave();
    if (MAR.sairTry <= 3) { out('saída falhou (' + MAR.sairTry + '/3) — tentando de novo'); await wait(1500); return sairOuRecarregar(); }
    out('não consegui sair — recarregando a página (a maratona retoma sozinha)');
    marSave();
    location.reload();
    return false;
  }

  /* ---------- correio: PEGAR as cartas (postGet) ---------- */
  async function pegarCorreio(V, rodadas) {
    rodadas = rodadas || 3;
    var total = 0, t;
    for (t = 0; t < rodadas; t++) {
      var r = null;
      try { r = await V.mkCall('post', {}); } catch (e) { out('correio: ' + String(e && e.message).slice(0, 50)); return total; }
      var box = (r && (r.post || r.box)) || (Array.isArray(r) ? r : []);
      if (!box.length) { if (!t) out('correio vazio'); break; }
      var abertas = 0, j;
      for (j = 0; j < box.length; j++) {
        var c = box[j];
        if (!c || c.got) continue;
        try {
          await V.mkCall('postGet', { id: c.id });
          total++; abertas++;
          var premio = (c.r || []).map(function (x) { return (x.t === 'chest' ? 'baú ' + x.k : x.t) + 'x' + (x.n || ''); }).join(', ');
          out('carta: ' + String(c.t || c.code || '').slice(0, 26) + (premio ? ' → ' + premio : ''));
        } catch (e) { P('postGet ' + c.id + ': ' + (e && e.message)); }
        await wait(300);
      }
      if (!abertas) break;
      await wait(800);
    }
    out('cartas coletadas: ' + total);
    return total;
  }

  /* ---------- itens: lê a ficha que o próprio jogo monta ---------- */

  /** o jogo monta o tooltip do item num div.stip a partir de [data-tip="item:ID"];
   *  em vez de refazer as contas, pedimos a ficha e lemos o resultado. */
  function extrairFichaItem(tip) {
    var nome = tip.querySelector('.itip-h b');
    var sub = tip.querySelector('.itip-h small');
    var conjunto = tip.querySelector('.itip-set');
    var equipado = tip.querySelector('i');
    var linhas = [], alvos = tip.querySelectorAll('ul li'), k;
    for (k = 0; k < alvos.length; k++) {
      var li = alvos[k], b = li.querySelector('b');
      linhas.push({ valor: b ? String(b.textContent).trim() : '', texto: String(li.textContent).replace(/\s+/g, ' ').trim() });
    }
    var partes = String((sub && sub.textContent) || '').split('·');
    return {
      nome: String((nome && nome.textContent) || '').trim(),
      slot: (partes[0] || '').trim(),
      raridade: (partes[1] || '').trim(),
      conjunto: String((conjunto && conjunto.textContent) || '').replace(/\s+/g, ' ').trim(),
      equipadoEm: String((equipado && equipado.textContent) || '').replace(/^Equipado em\s*/i, '').replace(/\s+/g, ' ').trim(),
      linhas: linhas
    };
  }

  function fichaItem(id) {
    if (!document.body) return null;
    var sonda = document.createElement('div');
    sonda.setAttribute('data-tip', 'item:' + id);
    sonda.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;pointer-events:none';
    document.body.appendChild(sonda);
    var ficha = null;
    try {
      sonda.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
      var tip = document.querySelector('.stip.item');
      if (tip) ficha = extrairFichaItem(tip);
      /* fecha o tooltip que acabamos de abrir */
      document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
    } catch (e) {
      P('ficha do item ' + id + ': ' + (e && e.message));
    }
    sonda.remove();
    return ficha;
  }

  function coletarItens(V) {
    var S = V.S && V.S();
    var bruto = (S && S.items) || [];
    var lista = [], i;
    for (i = 0; i < bruto.length; i++) {
      var it = bruto[i];
      if (!it || (it.r | 0) < 5) continue;
      var ficha = fichaItem(it.id) || {};
      var linhas = ficha.linhas || [];
      lista.push({
        id: it.id,
        nome: ficha.nome || it.nm || ('item #' + it.id),
        r: it.r | 0,
        raridade: ficha.raridade || RN[it.r | 0] || '',
        slot: ficha.slot || it.s || '',
        refino: it.rf | 0,
        conjunto: ficha.conjunto || '',
        equipadoEm: ficha.equipadoEm || '',
        bloqueado: !!it.lk,
        novo: !!it.nw,
        linhas: linhas,
        st: it.st ? Object.assign({}, it.st) : null,
        md: it.md ? Object.assign({}, it.md) : null,
        fonte: ficha.nome ? 'tooltip do jogo' : 'estado (tooltip indisponível)'
      });
    }
    return {
      lista: lista,
      inventario: bruto.length,
      n5: lista.filter(function (x) { return x.r === 5; }).length,
      n6: lista.filter(function (x) { return x.r === 6; }).length
    };
  }

  /* ---------- pipeline ---------- */
  async function pipeline(soLeitura) {
    var V = window.__VI;
    if (!V || !V.ACCT().user) { out('sem sessão'); return null; }
    var uid = V.ACCT().user.uid, g, i;
    var emailConta = V.ACCT().user.email || '';
    var cupons = null;
    if (soLeitura) {
      /* fechar a aba de uma conta: só leitura, nada de resgatar de novo */
      out('auditando a conta ' + uid.slice(0, 8) + ' (sem resgatar nada)…');
      try { await V.mkSync(); } catch (e) {}
    } else {
    out('resgatando na conta ' + uid.slice(0, 8) + '…');
    var ks = ['d', 'w', 'm'];
    for (g = 0; g < ks.length; g++) { try { await V.mkCall('freeGet', { k: ks[g] }); } catch (e) { P('freeGet ' + ks[g] + ': ' + (e && e.message)); } await wait(400); }
    var so = ['dc', 'ig', 'tt', 'x'];
    for (g = 0; g < so.length; g++) { try { await V.mkCall('social', { k: so[g] }); } catch (e) { P('social ' + so[g] + ': ' + (e && e.message)); } await wait(400); }
    try { await V.mkCall('login', {}); } catch (e) {}
    var antes = cuponsDoRegistro(emailConta);
    var pendentes = (cfg.codes || '').split(/\s+/).filter(Boolean).filter(function (c) {
      var n = normalizarCupom(c);
      return n && !(antes[n] && antes[n].r === 'ok');
    });
    out('cupons: ' + pendentes.length + ' a tentar (de ' + (cfg.codes || '').split(/\s+/).filter(Boolean).length + ' conhecidos)');
    var cupons = await resgatarCupons(V, pendentes, antes);
    cupons = cupons.cupons;

    await pegarCorreio(V);
    try { await V.mkSync(); } catch (e) {}
    await wait(1500);

    var st = null;
    try { st = await V.read('state', uid); } catch (e) {}
    if (st && st.chests) {
      out('baús no servidor: branco ' + (st.chests.branco | 0) + ' azul ' + (st.chests.azul | 0) + ' dourado ' + (st.chests.dourado | 0) + ' vermelho ' + (st.chests.vermelho | 0));
      var tipos = ['branco', 'azul', 'dourado', 'vermelho'], ti, n, c2, got, guard;
      for (ti = 0; ti < tipos.length; ti++) {
        n = st.chests[tipos[ti]] | 0; guard = 0;
        while (n > 0 && guard++ < 12) {
          c2 = Math.min(200, n);
          try {
            var rr = await V.mkCall('chest', { k: tipos[ti], n: c2, key: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) });
            got = (rr.res || []).length; n -= got;
            if (!got) break;
          } catch (e) { P('chest ' + tipos[ti] + ': ' + (e && e.message)); break; }
          await wait(200);
        }
      }
    } else out('sem state.chests');

    try { await V.mkSync(); } catch (e) {}
    await wait(1500);
    try { await V.mkCall('postClear', {}); } catch (e) {}
    }

    /* ---------- avaliação ---------- */
    var espera = soLeitura ? 3000 : 10000;
    out('Aguardando ' + (espera / 1000) + ' segundos antes de fechar a leitura…');
    await wait(espera);
    var uidAtual = V.ACCT().user && V.ACCT().user.uid;
    if (uidAtual !== uid) throw new Error('A conta mudou antes da leitura do perfil');

    var mit = null, supPerfil = null, erroPerfil = null, sup = [];
    try {
      var chip = document.querySelector('#acctChip');
      if (!chip) throw new Error('Botão de perfil não encontrado');
      if (!document.querySelector('#modalBox .pf-col')) {
        chip.click();
        var menuPerfil = await esperar(function () { return document.querySelector('[data-act="adPerfil"]'); }, 4000);
        if (!menuPerfil) throw new Error('opção Perfil não encontrada no menu da conta');
        menuPerfil.click();
      }
      var perfil = await esperar(function () { return document.querySelector('#modalBox .pf-col'); }, 8000);
      if (!perfil) throw new Error('perfil não abriu');
      var lerLinha = function (classe) {
        var linha = perfil.querySelector('.pf-rar.' + classe);
        var valores = linha && linha.querySelectorAll('.pf-ct b');
        if (!valores || valores.length !== 2) throw new Error('contagem do perfil incompleta');
        var h = valores[0].textContent.trim(), i = valores[1].textContent.trim();
        if (!/^\d+$/.test(h) || !/^\d+$/.test(i)) throw new Error('contagem do perfil inválida');
        return { h: Number(h), i: Number(i) };
      };
      mit = lerLinha('r5'); supPerfil = lerLinha('r6');
      if (supPerfil.i) sup.push(supPerfil.i + ' item(ns)');
      if (supPerfil.h) sup.push(supPerfil.h + ' herói(s)');
      out('perfil: mítico ' + mit.h + ' herói(s)/' + mit.i + ' ite(ns) · supremo ' + supPerfil.h + '/' + supPerfil.i);
      out('VEREDITO: ' + (sup.length ? 'SUPREMO (' + sup.join(', ') + ')' : 'sem supremo'));
    } catch (e) {
      erroPerfil = String((e && e.message) || e);
      out('perfil indisponível: ' + erroPerfil);
    }
    var fechar = document.querySelector('#modalBox [data-act="closeModal"], #modal [data-act="closeModal"]');
    if (fechar) fechar.click();
    await wait(600);

    var heroes = { lista: [], divergencia: null };
    try { heroes = await coletarHerois(V, mit, supPerfil); }
    catch (e) {
      P('heróis: ' + (e && e.message));
      heroes = { lista: [], divergencia: 'leitura dos heróis falhou: ' + ((e && e.message) || e) };
    }
    var itens = { lista: [], inventario: 0, n5: 0, n6: 0 };
    try { itens = coletarItens(V); }
    catch (e) {
      P('itens: ' + (e && e.message));
      itens.erro = 'leitura dos itens falhou: ' + ((e && e.message) || e);
    }
    out('itens míticos/supremos lidos: ' + itens.lista.filter(function (x) { return x.linhas && x.linhas.length; }).length + '/' + itens.lista.length
      + ' (inventário com ' + itens.inventario + ' itens)');

    if (heroes.divergencia) out('AVISO divergência: ' + heroes.divergencia);
    var erros = heroes.lista.filter(function (h) { return !!h.erro; }).length;
    out('heróis míticos/supremos lidos: ' + (heroes.lista.length - erros) + '/' + heroes.lista.length + (erros ? ' (' + erros + ' sem detalhe)' : ''));

    var contagens;
    if (mit && supPerfil) {
      contagens = {
        fonte: 'perfil do jogo',
        miticos: { itens: mit.i, herois: mit.h, total: mit.i + mit.h },
        supremos: { itens: supPerfil.i, herois: supPerfil.h, total: supPerfil.i + supPerfil.h }
      };
    } else {
      var h5 = heroes.lista.filter(function (h) { return h.r === 5; }).length;
      var h6 = heroes.lista.filter(function (h) { return h.r === 6; }).length;
      contagens = {
        fonte: 'estado local (perfil indisponível; itens não contados)',
        miticos: { itens: null, herois: h5, total: null },
        supremos: { itens: null, herois: h6, total: null }
      };
    }
    try {
      var log = JSON.parse(localStorage.getItem('vi_contas') || '[]');
      log.push({ uid: uid, at: Date.now(), item6: supPerfil ? supPerfil.i : null, hero6: supPerfil ? supPerfil.h : null, veredito: sup.length ? 'SUPREMO' : '-' });
      localStorage.setItem('vi_contas', JSON.stringify(log.slice(-500)));
    } catch (e) {}

    return {
      supremo: sup.length > 0,
      sup: sup,
      contagens: contagens,
      parcial: !(mit && supPerfil),
      erroPerfil: erroPerfil,
      herois: heroes.lista,
      itens: itens.lista,
      itensInventario: itens.inventario,
      cupons: cupons || cuponsDoRegistro(emailConta),
      erroItens: itens.erro || null,
      divergenciaHerois: heroes.divergencia,
      avaliacaoDisponivel: !!(mit && supPerfil) || heroes.lista.length > 0
    };
  }

  /* ---------- criar conta ---------- */
  async function criarConta(c) {
    var su = await esperar(function () { return document.querySelector('[data-ti="signup"]'); }, 15000);
    if (!su) { var sw = document.querySelector('[data-ti="switch"]'); if (sw) { sw.click(); await wait(1500); } }
    su = su || await esperar(function () { return document.querySelector('[data-ti="signup"]'); }, 8000);
    if (!su) return 'não apareceu a tela de criar conta';
    su.click();
    var f = await esperar(function () { return document.querySelector('form[data-f="signup"]'); }, 8000);
    if (!f) return 'formulário não apareceu';
    set(f.querySelector('input[name="name"]'), c.nick);
    set(f.querySelector('input[name="email"]'), c.email);
    set(f.querySelector('input[name="pw"]'), c.pw);
    var termos = f.querySelector('input[type="checkbox"]');
    if (termos && !termos.checked) { try { termos.click(); } catch (e) { termos.checked = true; termos.dispatchEvent(new Event('change', { bubbles: true })); } await wait(300); }
    var sub = f.querySelector('button[type="submit"]');
    if (!sub) return 'sem botão enviar';
    sub.click();
    var t0 = Date.now(), msg = '';
    while (Date.now() - t0 < 40000) {
      if (document.getElementById('ipBlock')) {
        var b = document.getElementById('ipBlock').querySelector('p');
        return 'BLOQUEADA: ' + String(b && b.textContent || 'limite de contas nesta rede').replace(/\s+/g, ' ').slice(0, 110);
      }
      var v = window.__VI;
      if (v && v.ACCT && v.ACCT().user && !document.querySelector('.ti-pop')) { await wait(1500); return null; }
      msg = erroForm();
      if (msg) break;
      await wait(400);
    }
    return 'não logou' + (msg ? ': ' + msg : ' (timeout)');
  }
  function salvar(c, res) {
    try {
      var b = JSON.parse(localStorage.getItem('vi_boas') || '[]');
      b.push({ email: c.email, pw: c.pw, nick: c.nick, uid: window.__VI.ACCT().user.uid, contagens: res.contagens, herois: res.herois, sup: res.sup, at: Date.now() });
      localStorage.setItem('vi_boas', JSON.stringify(b));
    } catch (e) {}
  }

  /* ---------- passo (usa MAR, sobrevive ao reload) ---------- */
  async function passo() {
    if (!MAR.ativo) return;
    lerUI();
    if (MAR.i >= MAR.n) { MAR.ativo = 0; marSave(); out('maratona concluída: ' + MAR.i + '/' + MAR.n); return; }
    var c = gerar(), err = null, tentativaNick = 0;
    while (true) {
      try { salvarRegistro(c, { status: 'pendente', criado: null, criadoEm: Date.now() }); }
      catch (e) { MAR.ativo = 0; marSave(); out('PARADO: não foi possível salvar credenciais: ' + e.message); return; }
      out('── ' + (MAR.i + 1) + '/' + MAR.n + ' → ' + c.email + ' · nick ' + c.nick + ' ──');
      err = await criarConta(c);
      if (!err) break;
      if (!/nick/i.test(err) || tentativaNick >= 2) break;
      tentativaNick++;
      try { salvarRegistro(c, { status: 'nick recusado — tentando outro', erro: err }); }
      catch (e) { MAR.ativo = 0; marSave(); out('PARADO: falha ao atualizar auditoria: ' + e.message); return; }
      out('nick recusado (' + err + ') — gerando outro');
      c = gerar();
      await wait(1200);
    }
    if (err) {
      try { salvarRegistro(c, { status: 'criação não confirmada', erro: err }); }
      catch (e) { MAR.ativo = 0; marSave(); out('PARADO: falha ao atualizar auditoria: ' + e.message); return; }
      out('criação falhou: ' + err);
      MAR.i++;
      if (/BLOQUEADA/i.test(err)) { MAR.ativo = 0; marSave(); out('PARANDO: rede com 4 contas — limite atingido; maratona encerrada'); painel(); return; }
      if (/LIMITE|beta|libera|inválido/i.test(err) || MAR.i >= MAR.n) { MAR.ativo = 0; marSave(); out('PARANDO: ' + err); painel(); return; }
      marSave(); await wait(MAR.gap * 1000); return passo();
    }
    try { salvarRegistro(c, { criado: true, uid: window.__VI.ACCT().user.uid, status: 'aguardando avaliação' }); }
    catch (e) { MAR.ativo = 0; marSave(); out('PARADO: falha ao atualizar auditoria: ' + e.message); return; }
    var res;
    try { res = await pipeline(); }
    catch (e) { out('Avaliação falhou: ' + e.message); res = { erro: String(e.message || e) }; }
    try {
      salvarRegistro(c, res && res.avaliacaoDisponivel ? {
        status: res.supremo ? 'boa' : (res.parcial ? 'avaliação parcial' : 'ruim'),
        contagens: res.contagens,
        herois: res.herois || [],
        itens: res.itens || [],
        itensInventario: res.itensInventario || 0,
        erroItens: res.erroItens || null,
        divergencia: res.divergenciaHerois || null,
        erroPerfil: res.erroPerfil || null,
        cupons: res.cupons || null,
        detalhesSupremos: res.sup
      } : { status: 'avaliação indisponível', cupons: (res && res.cupons) || null, erroAvaliacao: (res && (res.erroPerfil || res.erro)) || 'sem dados do perfil nem heróis' });
    } catch (e) { MAR.ativo = 0; marSave(); out('PARADO: falha ao salvar resultado: ' + e.message); return; }
    if (res && res.supremo) { salvar(c, res); out('✔ BOA — salva em vi_boas'); } else out(res && res.parcial ? '? sem veredito (avaliação parcial)' : '✘ descartada');
    MAR.i++; marSave();
    painel();
    if (MAR.i >= MAR.n || !MAR.ativo) { MAR.ativo = 0; marSave(); out('maratona concluída: ' + MAR.i + '/' + MAR.n); return; }
    out('saindo da conta para a próxima…');
    if (!await sairOuRecarregar()) return;          /* reload retoma no boot */
    await wait(MAR.gap * 1000);
    return passo();
  }

  async function maratona(semConfirmar) {
    lerUI();
    if (!semConfirmar && !confirm('Vai SAIR da conta atual e criar ' + L.n + ' conta(s) @' + DOM + '.\nContinuar?')) return;
    MAR = { ativo: 1, i: 0, n: L.n, gap: L.gap, sairTry: 0, ultimo: '' };
    marSave();
    out('maratona: ' + L.n + ' conta(s), intervalo ' + L.gap + 's');
    if (window.__VI && __VI.ACCT().user) { if (!await sairOuRecarregar()) return; }
    passo();
  }

  /* ---------- boot ---------- */
  var t0 = Date.now();
  (function tenta() {
    if (!window.__VI || !window.__VI.ACCT) {
      if (Date.now() - t0 > 90000) { P('desisti: o jogo não expôs o __VI nesta página'); return; }
      return setTimeout(tenta, 1000);
    }
    if (window.__launcherViAudit) botaoMini(); else painel();
    marLoad();
    P('auditor v5 pronto');
    if (MAR.ativo) {                                        /* retomou depois de um reload */
      if (MAR.i >= MAR.n) { MAR.ativo = 0; marSave(); out('maratona já concluída'); return; }
      out('retomando maratona: ' + (MAR.i + 1) + '/' + MAR.n);
      if (window.__VI.ACCT().user) {
        sairOuRecarregar().then(function (ok) { if (ok) passo(); });
      } else {
        setTimeout(passo, 2000);
      }
    }
  })();

  /* ---------- gancho para o launcher ---------- */
  window.__viAuditor = {
    versao: 1,
    /** estado(quantas) devolve as últimas linhas do log do auditor (padrão 10) */
    estado: function (quantas) {
      var n = Math.max(1, Math.min(60, parseInt(quantas, 10) || 10));
      return {
        ativo: !!MAR.ativo,
        passo: MAR.i,
        total: MAR.n,
        intervalo: MAR.gap,
        logado: !!(window.__VI && window.__VI.ACCT && window.__VI.ACCT().user),
        log: saida.slice(0, n)
      };
    },
    iniciar: function (quantas) {
      if (MAR.ativo) return 'já está rodando';
      L.n = Math.max(1, Math.min(4, parseInt(quantas, 10) || L.n || 4));
      var campo = document.getElementById('viAudN');
      if (campo) campo.value = String(L.n);
      maratona(true);
      return 'iniciada';
    },
    parar: function () {
      MAR.ativo = 0;
      marSave();
      out('maratona PARADA pelo launcher');
      return 'parada';
    },
    /** sessão desta aba lida do save do jogo (o que o launcher usa para saber que logou) */
    sessao: function () { return sessaoDaAba(); },

    /**
     * Auditoria sob demanda lendo o save do jogo — é o que o launcher usa em
     * "Auditar selecionadas" e antes de fechar a aba. Não depende de API do jogo
     * (o jogo não expõe nenhuma) nem da interface estar aberta.
     */
    auditarAgora: async function (uidPedido) {
      var sessao = sessaoDaAba();
      if (!sessao) return { erro: 'sem save nesta aba (conta não está logada aqui)' };
      var ficha = null;
      try {
        ficha = auditarDoSave(uidPedido || sessao.uid);
      } catch (e) {
        return { erro: 'leitura do save falhou: ' + ((e && e.message) || e) };
      }
      if (!ficha) return { erro: 'não achei o save desta conta' };

      var supremo = ficha.contagens.supremos.total > 0;
      var bicho = {
        status: supremo ? 'boa' : 'ruim',
        contagens: ficha.contagens,
        herois: ficha.herois,
        itens: ficha.itens,
        itensInventario: ficha.itensInventario,
        erroItens: null,
        divergencia: null,
        erroPerfil: null,
        cupons: cuponsDoRegistro(''),
        fonte: ficha.fonte,
        tokenServidor: ficha.tokenServidor,
        capacidades: ficha.capacidades,
        baús: ficha.baús,
        criada: ficha.criada,
        salvoEm: ficha.salvoEm,
        vistoEm: ficha.vistoEm,
        heroisTotal: ficha.heroisTotal,
        equipe: ficha.equipe,
        atualizadoEm: Date.now()
      };
      /* o save não guarda e-mail; o nome vem quando existe. Quem grava é o launcher
         (o registro local do auditor depende do e-mail, que aqui não temos). */
      var nome = ficha.nome || '';
      if (typeof out === 'function') {
        out('save lido: ' + ficha.heroisTotal + ' herói(s), ' + ficha.itensInventario + ' item(ns) · '
          + ficha.contagens.supremos.total + ' supremo(s) e ' + ficha.contagens.miticos.total + ' mítico(s)');
      }
      var saida = Object.assign({ uid: ficha.uid }, bicho);
      if (nome) saida.nick = nome;
      return saida;
    },
    /**
     * Rodada de cupons: tenta só os códigos que ainda não foram resgatados nesta conta.
     * Serve para passar cupom novo nas contas antigas sem reauditar tudo.
     * lista: texto (quebrado por espaço) ou array; vazio = usa os cupons do painel do auditor.
     */
    resgatarCuponsAgora: async function (lista) {
      var V = window.__VI;
      if (!V || !V.ACCT || !V.ACCT().user) return { erro: 'sem sessão nesta aba' };
      var uid = V.ACCT().user.uid, usuario = V.ACCT().user;
      var emailConta = usuario.email || '';
      var texto = Array.isArray(lista) ? lista.join(' ') : String(lista || cfg.codes || '');
      var codes = texto.split(/\s+/).filter(Boolean);
      if (!codes.length) return { erro: 'nenhum cupom informado' };

      var antes = cuponsDoRegistro(emailConta);
      var r;
      try {
        r = await resgatarCupons(V, codes, antes);
      } catch (e) {
        return { erro: String((e && e.message) || e) };
      }

      var identidade = { email: emailConta, nick: usuario.name || usuario.nick || '', uid: uid };
      var bicho = { cupons: r.cupons, cuponsEm: Date.now(), atualizadoEm: Date.now() };
      try { salvarRegistro(identidade, bicho); } catch (e) { P('salvar cupons: ' + (e && e.message)); }
      out('cupons desta conta: ' + Object.keys(r.cupons).filter(function (k) { return r.cupons[k].r === 'ok'; }).length
        + ' resgatado(s) · ' + r.tentados + ' tentado(s) agora');
      return Object.assign({ uid: uid, email: emailConta, nick: identidade.nick, tentadosAgora: r.tentados, cuponsNovos: r.novos }, bicho);
    },
    abrirPainel: function () { painel(); }
  };

})();