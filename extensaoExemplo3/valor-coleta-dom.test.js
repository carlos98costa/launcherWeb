/**
 * Teste do caminho "correio + baús" do auditor injetado (extensaoExemplo3/valor-auditor.user.js).
 *
 * Monta um DOM falso que imita a tela do jogo (HUD, #modal, #modalBox.m-post / .m-cxg,
 * #cxgBtns, seletor de tipos, .cxg.done, #toasts) e roda `__viAuditor.abrirBaus` /
 * `cuidarDaConta` de verdade.
 *
 * Regra que este teste existe para travar: em aba em segundo plano (webview escondida) o
 * `offsetParent` de TODO elemento é null. A versão antiga do `botaoDeBau()` filtrava por
 * `offsetParent !== null`, não achava botão nenhum e encerrava a conta com baús na tela
 * sem gravar motivo (15/12 01:39, conta MarinaSilva162: 1 aberto e 4 restantes).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const CAMINHO = __dirname + '/valor-auditor.user.js';

/** elemento falso: offsetParent null por padrão, como numa aba em segundo plano */
function el(extra = {}) {
  return Object.assign(
    {
      offsetParent: null, // <- o ponto do teste: não serve para decidir visibilidade
      disabled: false,
      dataset: {},
      className: '',
      textContent: '',
      innerText: '',
      style: {},
      children: [],
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener() {},
      appendChild(c) { this.children.push(c); },
      removeChild() {},
      setAttribute() {},
      getAttribute: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      focus() {},
      click() {},
      remove() {},
    },
    extra,
  );
}

/** troca a classList do elemento falso por uma que guarda os nomes de verdade */
function classeLista(alvo, classes) {
  const nomes = String(classes).split(' ').filter(Boolean);
  alvo.classList = {
    add: (c) => { if (!nomes.includes(c)) nomes.push(c); },
    remove: (c) => { const i = nomes.indexOf(c); if (i >= 0) nomes.splice(i, 1); },
    toggle() {},
    contains: (c) => nomes.includes(c),
  };
  return alvo;
}

/**
 * Jogo falso. `baus` é { tipo: quantidade }; `vip` liga o "abrir todos"; `travado` faz o
 * botão abrir mas não descontar; `semBotao` deixa os baús na tela com o botão desabilitado;
 * `atraso` exige N buscas até o painel montar os botões.
 */
function montarJogo(opcoes = {}) {
  const o = Object.assign({ baus: { branco: 5 }, vip: true, travado: false, semBotao: false, atraso: 0, cartas: 0, parede: false, noticia: false, nickAberto: false }, opcoes);
  const estado = {
    painel: false,
    bloqueio: !!o.bloqueio,
    noticia: !!o.noticia,
    correio: false,
    tipo: Object.keys(o.baus)[0] || 'branco',
    restantes: { ...o.baus },
    cartas: o.cartas,
    premios: 0,
    done: false,
    buscas: 0,
    ultimaLeva: 0,
    cliques: [],
    toasts: [],
    s: o.s || null,
    acct: o.acct || null,
    nickAberto: !!o.nickAberto,
    nickErr: '',
    nickTentados: [],
    cliquesJogar: 0,
    salvouLocal: 0,
    renderAcct: 0,
    s1Msg: '',
  };

  const descontar = (tipo, quantos) => {
    if (o.travado) return 0;
    const n = Math.min(quantos, estado.restantes[tipo] || 0);
    estado.restantes[tipo] = (estado.restantes[tipo] || 0) - n;
    estado.premios += n;
    return n;
  };

  const painelEl = classeLista(el(), 'modal-box m-cxg');

  const botao = (act, aoClicar, extra = {}) => el(Object.assign({
    dataset: { act },
    click() { estado.cliques.push(act); aoClicar(); },
  }, extra));

  /** baús são abertos em levas; o jogo marca .cxg.done quando a leva termina */
  const abrirLeva = (tipo, quantos) => {
    estado.done = false;
    const n = descontar(tipo, quantos);
    estado.ultimaLeva = n;
    if (n > 0) estado.done = true;
  };

  const seletorTipo = (k) => botao('trayOpen', () => { estado.tipo = k; }, {
    dataset: { act: 'trayOpen', k },
    textContent: 'Baús ' + k + ' ' + (estado.restantes[k] || 0),
    getAttribute: (n) => (n === 'data-k' ? k : null),
  });

  /* ---------- tela "Escolha seu nick" (e botão JOGAR da S1) ---------- */
  const inputNick = el({ value: '' });
  const errNick = el({ textContent: '' });
  const botaoNick = el({
    click() {
      const nick = inputNick.value;
      estado.nickTentados.push(nick);
      if (o.aoNick) return o.aoNick(nick, estado);
      estado.s.prof.nick = nick;
      estado.nickAberto = false;
    },
  });
  const formNickEl = el({
    querySelector(sel) {
      if (sel === 'input[name="nick"]') return inputNick;
      if (sel === 'button[type="submit"], button') return botaoNick;
      return null;
    },
    requestSubmit() { botaoNick.click(); },
  });
  const nickBox = classeLista(el({ className: 'modal-box m-nick' }), 'modal-box m-nick');
  const botaoEntrar = el({
    click() {
      estado.cliquesJogar += 1;
      if (o.aoJogar) o.aoJogar(estado);
    },
  });

  function procurar(sel) {
    if (sel === '#modalBox.m-nick') return estado.nickAberto ? nickBox : null;
    if (sel === '#modalBox.m-nick #nickF' || sel === '#modalBox.m-nick form') return estado.nickAberto ? formNickEl : null;
    if (sel === '#title [data-ti="enter"]' || sel === '#title .s1c-go' || sel === '#title [data-ti="play"]') return botaoEntrar;
    if (sel === '#title .s1c-msg') return estado.s1Msg ? el({ textContent: estado.s1Msg }) : null;
    if (sel === '[data-act="hudChest"]') return botao('hudChest', () => {
      if (estado.bloqueio || estado.noticia) return;   // modal alheio aberto impede o HUD
      if (o.semEspaco) { estado.bloqueio = true; return; }
      estado.painel = true;
      estado.buscas = 0;
    });
    if (sel === '#modalBox.m-pick .cxg-full p') {
      return estado.bloqueio && o.semEspaco ? el({ textContent: o.semEspaco }) : null;
    }
    if (sel === '[data-act="postOpen"]') return botao('postOpen', () => { estado.correio = true; });
    if (sel === '#modalBox.m-cxg') return estado.painel ? painelEl : null;
    if (sel === '#modalBox.m-pick') return estado.bloqueio ? el({ className: 'modal-box m-pick' }) : null;
    if (sel === '#modalBox.m-post') return estado.correio ? el() : null;
    if (sel === '#modalBox.m-cxg #cxgBtns') {
      if (!estado.painel) return null;
      estado.buscas += 1;
      return estado.buscas > o.atraso ? el() : null;
    }
    if (sel === '.m-post .pst-empty') return estado.correio && !estado.cartas ? el({ textContent: 'Nenhuma carta por enquanto.' }) : null;
    if (sel === '.m-post .pst-list') return estado.correio && estado.cartas ? el() : null;
    if (sel === '.m-post [data-act="postAll"]') {
      return estado.correio && estado.cartas
        ? botao('postAll', () => {
          estado.toasts = [estado.cartas + ' cartas abertas. Os prêmios já estão na sua conta.'];
          estado.cartas = 0;
        })
        : null;
    }
    if (sel === '.m-post .pst-list [data-act="postGet"]') return null;
    if (sel === '.modal-box [data-act="closeModal"]') return el({ click: () => { estado.cliques.push('closeModal'); estado.painel = false; estado.correio = false; estado.bloqueio = false; estado.noticia = false; } });
    if (sel === '#modalBox.m-cxg [data-act="openAllVip"]') {
      if (!estado.painel || !o.vip) return null;
      if ((estado.restantes[estado.tipo] || 0) <= 0) return null;
      // como no jogo: o botão existe sempre, mas o servidor o deixa desabilitado enquanto não pode abrir
      return botao('openAllVip', () => { if (!o.semBotao) abrirLeva(estado.tipo, estado.restantes[estado.tipo] || 0); }, { disabled: !!o.semBotao });
    }
    if (sel === '#modalBox.m-cxg [data-act="openAllVip"] small') return el({ textContent: String(estado.restantes[estado.tipo] || 0) });
    if (sel === '#modalBox.m-cxg [data-act="openAuto"]') {
      if (!estado.painel) return null;
      if ((estado.restantes[estado.tipo] || 0) <= 0) return null;
      return botao('openAuto', () => { if (!o.semBotao) abrirLeva(estado.tipo, 10); }, {
        disabled: !!o.semBotao,
        dataset: { act: 'openAuto', k: estado.tipo },
        getAttribute: (n) => (n === 'data-k' ? estado.tipo : null),
      });
    }
    if (sel === '#modalBox.m-cxg [data-act="openMany"]') {
      if (!estado.painel) return null;
      if ((estado.restantes[estado.tipo] || 0) <= 0) return null;
      return botao('openMany', () => { if (!o.semBotao) abrirLeva(estado.tipo, 1); }, {
        disabled: !!o.semBotao,
        dataset: { act: 'openMany', k: estado.tipo },
        textContent: 'Abrir outro (' + (estado.restantes[estado.tipo] || 0) + ')',
        getAttribute: (n) => (n === 'data-k' ? estado.tipo : null),
      });
    }
    if (sel === '#modalBox.m-cxg .cxg.done') return estado.done ? el() : null;
    return null;
  }

  const doc = {
    body: Object.assign(el(), {
      textContent: o.parede
        ? 'LIMITE DE CONTAS NESTA REDE\nEsta rede já tem 4 contas do VALOR IDLE.\nNão deu para carregar seu progresso agora.'
        : '',
      innerText: o.parede
        ? 'LIMITE DE CONTAS NESTA REDE\nEsta rede já tem 4 contas do VALOR IDLE.\nNão deu para carregar seu progresso agora.'
        : 'Correio',
    }),
    createElement: () => el(),
    getElementById(id) {
      if (id === 'modal') return classeLista(el(), estado.painel || estado.correio || estado.bloqueio || estado.noticia || estado.nickAberto ? '' : 'hidden');
      if (id === 'modalBox') {
        if (estado.nickAberto) return nickBox;
        if (estado.bloqueio) return el({ className: 'modal-box m-pick' });
        if (estado.painel) return painelEl;
        if (estado.noticia) return el({ className: 'modal-box m-news' });
        return estado.correio ? el() : null;
      }
      if (id === 'nickF') return estado.nickAberto ? formNickEl : null;
      if (id === 'nickErr') { errNick.textContent = estado.nickErr || ''; return errNick; }
      if (id === 'title') return el({ classList: { contains: () => false } });
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '#modalBox.m-cxg [data-act="trayOpen"][data-k]') {
        return estado.painel ? Object.keys(estado.restantes).map(seletorTipo) : [];
      }
      if (sel.indexOf('.cxc-out') >= 0) {
        const itens = [];
        for (let i = 0; i < estado.ultimaLeva; i++) {
          itens.push(el({ dataset: { act: 'item' }, textContent: 'Calça Sombria Lendário Calça +23 Ataque' }));
        }
        return estado.painel ? itens : [];
      }
      if (sel === '#toasts .toast') return estado.toasts.map((t) => el({ textContent: t }));
      if (sel === '.m-post .pst-list .pst-m') {
        return estado.correio ? Array.from({ length: estado.cartas }, () => el()) : [];
      }
      return [];
    },
    querySelector(sel) {
      for (const parte of String(sel).split(',').map((s) => s.trim())) {
        const achado = procurar(parte);
        if (achado) return achado;
      }
      return null;
    },
  };

  const contexto = {
    window: Object.assign({ __viForcarHost: true, __viAuto: o.auto || { baus: false, off: false, cicloMs: 30000 } }, o.V ? { __VI: o.V } : {}),
    document: doc,
    location: { hostname: 'localhost' },
    localStorage: { length: 0, key: () => null, getItem: () => null, setItem() {} },
    console: { log() {}, warn() {}, error() {} },
    Date,
    Promise,
    Event: class Event { constructor(type) { this.type = type; } },
    setTimeout: (fn) => setTimeout(fn, 0), // as esperas do auditor não gastam tempo real
    setInterval: (fn, ms) => { (o.intervalos = o.intervalos || []).push({ fn, ms }); return 0; },
    clearTimeout,
  };
  vm.runInNewContext(fs.readFileSync(CAMINHO, 'utf8'), contexto);
  return { api: contexto.window.__viAuditor, estado, opcoes: o, janela: contexto.window };
}

/** resultado no mesmo formato que `cuidarDaConta` monta */
function resultadoVazio() {
  return {
    correio: { cartas: 0, pendentes: 0, pegas: 0, resumo: [], aviso: '' },
    baus: { abertos: 0, levas: 0, restantes: null, itens: 0, herois: 0, raridades: {}, nomes: [], aviso: '', parou: '' },
  };
}

test('abre todos os baús mesmo com offsetParent null (aba em segundo plano)', async () => {
  const { api, estado } = montarJogo({ baus: { branco: 5, azul: 3 }, vip: true });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.equal(estado.restantes.branco, 0, 'sobrou baú branco');
  assert.equal(estado.restantes.azul, 0, 'sobrou baú azul');
  assert.equal(r.baus.abertos, 8, 'contou os baús que o jogo descontou');
  assert.equal(r.baus.restantes, 0);
  assert.equal(r.baus.parou, '', 'não pode registrar motivo de parada');
  assert.ok(estado.cliques.indexOf('openAllVip') >= 0);
});

test('sem VIP abre um por vez e passa por todos os tipos', async () => {
  const { api, estado } = montarJogo({ baus: { branco: 2, azul: 1 }, vip: false });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.equal(estado.restantes.branco, 0);
  assert.equal(estado.restantes.azul, 0);
  assert.equal(r.baus.abertos, 3);
  assert.equal(r.baus.restantes, 0);
  assert.ok(estado.cliques.indexOf('trayOpen') >= 0, 'deveria trocar de tipo de baú');
});

test('espera o painel montar antes de desistir', async () => {
  const { api, estado } = montarJogo({ baus: { branco: 4 }, vip: true, atraso: 30 });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.equal(estado.restantes.branco, 0);
  assert.equal(r.baus.abertos, 4);
});

test('painel com baús e sem botão liberado registra o motivo', async () => {
  const { api, estado } = montarJogo({ baus: { branco: 4 }, semBotao: true });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.equal(estado.restantes.branco, 4, 'nada foi aberto');
  assert.match(r.baus.parou, /não liberou o botão/);
  assert.match(r.baus.parou, /4/);
});

test('contador que não desconta para o laço e diz o porquê', async () => {
  const { api, estado } = montarJogo({ baus: { branco: 3 }, vip: false, travado: true });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.equal(estado.restantes.branco, 3);
  assert.match(r.baus.parou, /não descontou/);
});

test('sem baú nenhum não trava e não inventa abertura', async () => {
  const { api } = montarJogo({ baus: {} });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.equal(r.baus.abertos, 0);
  assert.equal(r.baus.levas, 0);
  assert.equal(r.baus.parou, '');
});

test('cuidarDaConta pega o correio e abre os baús na mesma passada', async () => {
  const { api, estado } = montarJogo({ baus: { branco: 2 }, vip: true, cartas: 3 });
  const r = await api.cuidarDaConta({});
  assert.equal(r.erro, null);
  assert.equal(r.correio.pegas, 3, 'pegou as 3 cartas');
  assert.equal(estado.correio, false, 'fechou o correio antes dos baús');
  assert.equal(estado.restantes.branco, 0, 'abriu os baús depois do correio');
  assert.equal(r.baus.abertos, 2);
  assert.equal(r.fase, 'concluído');
});

test('limite de rede interrompe antes de mexer no correio', async () => {
  const { api, estado } = montarJogo({ parede: true });
  const r = await api.cuidarDaConta({});
  assert.match(r.erro, /limite de rede/i);
  assert.equal(r.limiteRede, true);
  assert.deepEqual(estado.cliques.filter((c) => c !== 'closeModal'), [], 'não clica em nada na conta barrada');
});

test('com window.__VI abre os baús pela API validada (mkCall chest), sem clicar na tela', async () => {
  const chamadas = [];
  const servidor = { chests: { branco: 450, azul: 3, dourado: 0, vermelho: 1 } };
  let sincronizou = false;
  const V = {
    ACCT: () => ({ user: { uid: 'u1' } }),
    S: () => ({ dchests: [{ c: 'cav', slot: 1 }, { c: 'cav', slot: 1 }] }),
    read: async (colecao, uid) => { assert.equal(colecao, 'state'); assert.equal(uid, 'u1'); return servidor; },
    mkCall: async (nome, args) => {
      chamadas.push([nome, args.k, args.n, args.slot]);
      return { res: Array.from({ length: args.n }, (_, i) => ({ sold: i % 2 === 0, obj: { r: 3 } })) };
    },
    mkSync: async () => { sincronizou = true; },
    renderTop() {}, renderPanel() {},
  };
  const { api, estado } = montarJogo({ V });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.deepEqual(estado.cliques, [], 'não pode clicar na tela quando a API existe');
  // 450 branco em levas de 200 (200+200+50), 3 azul, 1 vermelho, e 2 de masmorra de uma vez
  assert.deepEqual(chamadas.map((c) => [c[1], c[2]]), [['branco', 200], ['branco', 200], ['branco', 50], ['azul', 3], ['vermelho', 1], ['cav', 2]]);
  assert.equal(chamadas[5][3], '1');
  assert.equal(r.baus.abertos, 456);
  assert.equal(r.baus.restantes, 0);
  assert.equal(r.baus.parou, '');
  assert.equal(sincronizou, true);
});

test('se a API falhar, cai para a tela e ainda abre os baús', async () => {
  const V = {
    ACCT: () => ({ user: { uid: 'u1' } }),
    read: async () => { throw new Error('offline'); },
    mkCall: async () => { throw new Error('offline'); },
  };
  const { api, estado } = montarJogo({ V, baus: { branco: 3 }, vip: true });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.equal(estado.restantes.branco, 0);
  assert.equal(r.baus.abertos, 3);
});


test('modal de outro assunto (recompensa offline, m-pick) é fechado antes de abrir os baús', async () => {
  const { api, estado } = montarJogo({ baus: { branco: 3 }, vip: true, bloqueio: true });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.ok(estado.cliques.indexOf('closeModal') >= 0, 'fechou o modal que bloqueava');
  assert.equal(estado.restantes.branco, 0, 'e abriu os baús depois');
  assert.equal(r.baus.abertos, 3);
});

test('Inventário cheio ao clicar no HUD encerra a coleta sem tentar de novo', async () => {
  const motivo = 'Você não tem espaço no inventário para pegar mais itens.';
  const { api, estado } = montarJogo({ baus: { branco: 1 }, cartas: 1, semEspaco: motivo });
  const r = await api.cuidarDaConta({});
  assert.equal(r.erro, 'Inventário cheio: ' + motivo);
  assert.equal(r.fase, 'baús');
  assert.equal(r.correio.pegas, 1, 'preserva a coleta já feita');
  assert.equal(r.baus.abertos, 0);
  assert.equal(estado.restantes.branco, 1);
  assert.equal(estado.cliques.filter((acao) => acao === 'hudChest').length, 1);
});

test('o __VI que chega tarde (jogo ainda subindo) é esperado: usa a API e não a tela', async () => {
  const chamadas = [];
  const V = {
    ACCT: () => ({ user: { uid: 'u1' } }), S: () => ({ dchests: [] }),
    read: async () => ({ chests: { branco: 2, azul: 0, dourado: 0, vermelho: 0 } }),
    mkCall: async (n, a) => { chamadas.push(a.k + ':' + a.n); return { res: Array.from({ length: a.n }, () => ({ sold: false })) }; },
    mkSync: async () => {}, renderTop() {}, renderPanel() {},
  };
  const { api, estado, janela } = montarJogo({});
  let leituras = 0;
  Object.defineProperty(janela, '__VI', { get() { leituras += 1; return leituras > 6 ? V : undefined; }, configurable: true });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.deepEqual(chamadas, ['branco:2']);
  assert.deepEqual(estado.cliques, [], 'não caiu para a tela');
});

test('sem __VI nenhum: cai na tela e o log diz o motivo', async () => {
  const { api, estado } = montarJogo({ baus: { branco: 1 }, vip: true });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.equal(estado.restantes.branco, 0);
  assert.ok(api.estado(20).log.some((l) => /sem API \(__VI ausente/.test(l)), 'o log explica por que usou a tela');
});

test('modal de notícias (m-news) é fechado logo e os baús abrem sem esperar o ciclo de 2,5 s', async () => {
  const { api, estado } = montarJogo({ baus: { branco: 2 }, vip: true, noticia: true });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  const fecha = estado.cliques.indexOf('closeModal');
  const abre = estado.cliques.indexOf('hudChest');
  assert.ok(fecha >= 0, 'fechou o modal de notícias');
  assert.ok(abre > fecha, 'clicou no HUD depois de fechar');
  assert.equal(estado.restantes.branco, 0);
  assert.equal(r.baus.parou, '');
  assert.equal(r.baus.abertos, 2);
});

test('conta em prévia local (uid "local") não coleta, não audita e não resgata cupons', async () => {
  const V = { ACCT: () => ({ mode: 'local', user: { uid: 'local', provider: 'local', email: '' } }) };
  const { api, estado } = montarJogo({ V, baus: { branco: 2 }, vip: true });
  const r = await api.cuidarDaConta({});
  assert.match(r.erro, /prévia local/);
  assert.equal(r.baus.abertos, 0);
  assert.deepEqual(estado.cliques.filter((c) => c !== 'closeModal'), [], 'não clica em nada no jogo');
  const a = await api.auditarAgora();
  assert.equal(a.codigo, 'previa-local');
  assert.match(a.erro, /prévia local/);
  const c = await api.resgatarCuponsAgora(['BEMVINDOVLAD']);
  assert.match(c.erro, /prévia local/);
});

/* ---------- tela "Escolha seu nick" ---------- */

function acctReal(email = 'conta@buslink24.com') {
  return { mode: 'firebase', user: { uid: 'u1', email, provider: 'password', fresh: true } };
}

test('garantirNick recupera o nick que já existe no servidor (nickMine) e fecha o modal', async () => {
  let jogo;
  const V = {
    ACCT: () => jogo.estado.acct,
    S: () => jogo.estado.s,
    nickMine: async () => 'V3sfn5vq',
    saveLocal() { jogo.estado.salvouLocal += 1; },
    renderAcct() { jogo.estado.renderAcct += 1; },
    closeModal() { jogo.estado.nickAberto = false; },
  };
  jogo = montarJogo({
    V,
    nickAberto: true,
    s: { prof: { nick: '' } },
    acct: acctReal(),
  });
  const r = await jogo.api.garantirNick();
  assert.equal(r.ok, true);
  assert.equal(r.nick, 'V3sfn5vq');
  assert.equal(jogo.estado.s.prof.nick, 'V3sfn5vq', 'aplicou o nick no estado do jogo');
  assert.equal(jogo.estado.nickAberto, false, 'fechou o modal de nick');
  assert.equal(jogo.estado.salvouLocal, 1, 'salvou o nick no save local');
  assert.equal(jogo.estado.renderAcct, 1, 'atualizou o topo/perfil');
  assert.deepEqual(jogo.estado.nickTentados, [], 'não precisou enviar nick novo');
});

test('garantirNick preenche o formulário e envia um nick válido até o jogo confirmar', async () => {
  let jogo;
  const V = {
    ACCT: () => jogo.estado.acct,
    S: () => jogo.estado.s,
    nickMine: async () => null,
    nickSuggest: () => 'ab', // sugestão inválida: precisa gerar outro
    nickNewCheck: () => '',
    saveLocal() {},
    renderAcct() {},
    closeModal() { jogo.estado.nickAberto = false; },
  };
  jogo = montarJogo({
    V,
    nickAberto: true,
    s: { prof: { nick: '' } },
    acct: acctReal(),
    aoNick(nick, estado) {
      if (!/^[A-Za-z0-9_]{3,16}$/.test(nick)) { estado.nickErr = 'Nick inválido.'; return; }
      estado.nickErr = '';
      estado.s.prof.nick = nick;
      estado.nickAberto = false;
    },
  });
  const r = await jogo.api.garantirNick();
  assert.equal(r.ok, true);
  assert.equal(r.nick, jogo.estado.s.prof.nick);
  assert.match(r.nick, /^[A-Za-z0-9_]{3,16}$/, 'confirmou um nick válido');
  assert.notEqual(r.nick, 'ab');
  assert.equal(jogo.estado.nickAberto, false, 'saiu do modal de nick');
  assert.deepEqual(jogo.estado.nickTentados, [r.nick]);
});

test('garantirNick tenta outro candidato quando o jogo recusa o primeiro', async () => {
  let jogo;
  const V = {
    ACCT: () => jogo.estado.acct,
    S: () => jogo.estado.s,
    nickMine: async () => null,
    nickSuggest: () => 'Candidato1',
    nickNewCheck: () => '',
    saveLocal() {},
    renderAcct() {},
    closeModal() { jogo.estado.nickAberto = false; },
  };
  jogo = montarJogo({
    V,
    nickAberto: true,
    s: { prof: { nick: '' } },
    acct: acctReal(),
    aoNick(nick, estado) {
      if (estado.nickTentados.length === 1) {
        estado.nickErr = 'Esse nick já está em uso. Tente outro.';
        return;
      }
      estado.nickErr = '';
      estado.s.prof.nick = nick;
      estado.nickAberto = false;
    },
  });
  const r = await jogo.api.garantirNick();
  assert.equal(r.ok, true);
  assert.equal(jogo.estado.nickAberto, false);
  assert.equal(jogo.estado.nickTentados.length, 2, 'tentou dois nicks');
  assert.equal(jogo.estado.nickTentados[0], 'Candidato1');
  assert.equal(r.nick, jogo.estado.nickTentados[1]);
  assert.ok(jogo.api.estado(20).log.some((l) => /recusado: Esse nick já está em uso/.test(l)));
});

test('garantirNick falha com erro claro e mantém o modal aberto quando todos os nicks são recusados', async () => {
  let jogo;
  const V = {
    ACCT: () => jogo.estado.acct,
    S: () => jogo.estado.s,
    nickMine: async () => null,
    nickSuggest: () => 'Candidato1',
    nickNewCheck: () => '',
    saveLocal() {},
    renderAcct() {},
    closeModal() { jogo.estado.nickAberto = false; },
  };
  jogo = montarJogo({
    V,
    nickAberto: true,
    s: { prof: { nick: '' } },
    acct: acctReal(),
    aoNick(nick, estado) {
      estado.nickErr = 'Esse nick não pode ser usado. Tente outro.';
    },
  });
  const r = await jogo.api.garantirNick();
  assert.equal(r.ok, false);
  assert.match(r.erro, /conta presa no nick/);
  assert.match(r.erro, /não pode ser usado/);
  assert.equal(jogo.estado.nickAberto, true, 'não fechou o modal fingindo sucesso');
  assert.ok(jogo.estado.nickTentados.length >= 2, 'tentou mais de um candidato');
});

test('cuidarDaConta sai do nick antes de falar com a API e não chama state sem nick', async () => {
  const eventos = [];
  let jogo;
  const V = {
    ACCT: () => jogo.estado.acct,
    S: () => jogo.estado.s,
    nickMine: async () => null,
    nickSuggest: () => null,
    nickNewCheck: () => '',
    saveLocal() {},
    renderAcct() {},
    closeModal() { eventos.push('nick-fechado'); jogo.estado.nickAberto = false; },
    read: async (colecao) => {
      eventos.push('read:' + colecao);
      if (!jogo.estado.s.prof.nick) throw new Error('leu state sem nick');
      return { chests: { branco: 0, azul: 0, dourado: 0, vermelho: 0 } };
    },
    mkCall: async () => ({ res: [] }),
    mkSync: async () => {},
    renderTop() {}, renderPanel() {},
  };
  jogo = montarJogo({
    V,
    nickAberto: true,
    baus: {},
    s: { prof: { nick: '' }, dchests: [] },
    acct: acctReal(),
    aoNick(nick, estado) {
      estado.nickErr = '';
      estado.s.prof.nick = nick;
      estado.nickAberto = false;
    },
  });
  const r = await jogo.api.cuidarDaConta({});
  assert.equal(r.erro, null);
  assert.ok(eventos.includes('read:state'), 'depois de resolver o nick seguiu para a API');
  assert.equal(jogo.estado.s.prof.nick.length >= 3, true);
  assert.equal(jogo.estado.nickAberto, false);
  assert.equal(jogo.estado.nickTentados.length, 1, 'enviou um único nick válido');
});

test('garantirNick insiste no JOGAR da S1 quando a primeira tentativa falha e resolve o nick depois', async () => {
  let jogo;
  const V = {
    ACCT: () => jogo.estado.acct,
    S: () => jogo.estado.s,
    nickMine: async () => null,
    nickSuggest: () => null,
    nickNewCheck: () => '',
    saveLocal() {},
    renderAcct() {},
    closeModal() { jogo.estado.nickAberto = false; },
  };
  jogo = montarJogo({
    V,
    nickAberto: false,
    s: null,
    acct: acctReal(),
    aoJogar(estado) {
      if (estado.cliquesJogar === 1) {
        estado.s1Msg = 'Não deu para carregar seu progresso agora. Confira a internet e toque em Entrar de novo.';
        return;
      }
      estado.s1Msg = '';
      estado.s = { prof: { nick: '' } };
      estado.nickAberto = true;
    },
    aoNick(nick, estado) {
      estado.nickErr = '';
      estado.s.prof.nick = nick;
      estado.nickAberto = false;
    },
  });
  const r = await jogo.api.garantirNick();
  assert.equal(r.ok, true, 'não desistiu na primeira falha transitória da S1');
  assert.match(r.nick, /^[A-Za-z0-9_]{3,16}$/);
  assert.equal(jogo.estado.cliquesJogar, 2, 'clicou em JOGAR de novo após o erro da S1');
  assert.equal(jogo.estado.nickAberto, false);
  assert.ok(jogo.api.estado(20).log.some((l) => /S1 não carregou o progresso; tentando entrar de novo/.test(l)));
});

test('garantirNick clica JOGAR na S1 e, se o jogo não carregar o progresso, falha com erro claro após insistir', async () => {
  let jogo;
  const V = {
    ACCT: () => jogo.estado.acct,
    S: () => jogo.estado.s,
  };
  jogo = montarJogo({
    V,
    nickAberto: false,
    s: null,
    acct: acctReal(),
    aoJogar(estado) {
      estado.s1Msg = 'Não deu para carregar seu progresso agora. Confira a internet e toque em Entrar de novo.';
    },
  });
  const r = await jogo.api.garantirNick();
  assert.equal(r.ok, false);
  assert.match(r.erro, /não deu para carregar o progresso/i);
  assert.equal(jogo.estado.cliquesJogar, 3, 'tentou o JOGAR 3 vezes no total e não ficou insistindo para sempre');
  assert.equal(jogo.estado.nickAberto, false);
});

test('garantirNick não dá sucesso falso quando o jogo abre com S mas sem prof/nick nem modal', async () => {
  let jogo;
  const V = {
    ACCT: () => jogo.estado.acct,
    S: () => jogo.estado.s,
  };
  jogo = montarJogo({
    V,
    nickAberto: false,
    s: null,
    acct: acctReal(),
    aoJogar(estado) {
      estado.s = {}; // init() antes do profEnter preencher o perfil
    },
  });
  const r = await jogo.api.garantirNick();
  assert.equal(r.ok, false);
  assert.match(r.erro, /sem nick e o jogo não abriu o pedido de nick/);
  assert.equal(jogo.estado.nickAberto, false);
});

test('cuidarDaConta cancela com erro claro e não chama a API se o nick não for resolvido', async () => {
  const leituras = [];
  let jogo;
  const V = {
    ACCT: () => jogo.estado.acct,
    S: () => jogo.estado.s,
    nickMine: async () => null,
    nickSuggest: () => null,
    nickNewCheck: () => '',
    saveLocal() {},
    renderAcct() {},
    closeModal() { jogo.estado.nickAberto = false; },
    read: async (colecao) => { leituras.push(colecao); return { chests: { branco: 3 } }; },
    mkCall: async () => { leituras.push('mkCall'); return { res: [] }; },
  };
  jogo = montarJogo({
    V,
    nickAberto: true,
    s: { prof: { nick: '' }, dchests: [] },
    acct: acctReal(),
    aoNick(nick, estado) {
      estado.nickErr = 'Esse nick não pode ser usado. Tente outro.';
    },
  });
  const r = await jogo.api.cuidarDaConta({});
  assert.match(r.erro, /conta presa no nick/);
  assert.equal(r.fase, 'nick');
  assert.deepEqual(leituras, [], 'não chamou state/mkCall sem nick (evita Missing or insufficient permissions)');
  assert.equal(jogo.estado.nickAberto, true, 'deixou o modal aberto para o usuário ver o motivo');
});
