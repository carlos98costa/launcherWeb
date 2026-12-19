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
  const o = Object.assign({ baus: { branco: 5 }, vip: true, travado: false, semBotao: false, atraso: 0, cartas: 0, parede: false }, opcoes);
  const estado = {
    painel: false,
    bloqueio: !!o.bloqueio,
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

  function procurar(sel) {
    if (sel === '[data-act="hudChest"]') return botao('hudChest', () => {
      if (estado.bloqueio) return;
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
    if (sel === '.modal-box [data-act="closeModal"]') return el({ click: () => { estado.cliques.push('closeModal'); estado.painel = false; estado.correio = false; estado.bloqueio = false; } });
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
      if (id === 'modal') return classeLista(el(), estado.painel || estado.correio || estado.bloqueio ? '' : 'hidden');
      if (id === 'modalBox') {
        if (estado.bloqueio) return el({ className: 'modal-box m-pick' });
        return estado.painel ? painelEl : (estado.correio ? el() : null);
      }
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
    vipOn: () => true,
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
  // VIP: 450 branco em levas de 200 (200+200+50), 3 azul, 1 vermelho, e 2 de masmorra de uma vez
  assert.deepEqual(chamadas.map((c) => [c[1], c[2]]), [['branco', 200], ['branco', 200], ['branco', 50], ['azul', 3], ['vermelho', 1], ['cav', 2]]);
  assert.equal(chamadas[5][3], '1');
  assert.equal(r.baus.abertos, 456);
  assert.equal(r.baus.restantes, 0);
  assert.equal(r.baus.parou, '');
  assert.equal(sincronizou, true);
});

test('sem VIP a API abre o branco em levas de 10 e os outros (e a masmorra) de 1 em 1', async () => {
  // pós-lançamento o servidor recusa n>1 fora do branco: "Abrir vários baús de uma vez é vantagem do VIP"
  const chamadas = [];
  const servidor = { chests: { branco: 23, azul: 2, dourado: 0, vermelho: 1 } };
  const V = {
    ACCT: () => ({ user: { uid: 'u1' } }),
    S: () => ({ dchests: [{ c: 'cav', slot: 1 }, { c: 'cav', slot: 1 }] }),
    vipOn: () => false,
    read: async () => servidor,
    mkCall: async (nome, args) => { chamadas.push([args.k, args.n]); return { res: Array.from({ length: args.n }, () => ({ sold: false, obj: { r: 3 } })) }; },
    mkSync: async () => {}, renderTop() {}, renderPanel() {},
  };
  const { api, estado } = montarJogo({ V });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.deepEqual(estado.cliques, [], 'não clica na tela: a API deu conta');
  assert.deepEqual(chamadas, [['branco', 10], ['branco', 10], ['branco', 3], ['azul', 1], ['azul', 1], ['vermelho', 1], ['cav', 1], ['cav', 1]]);
  assert.equal(r.baus.abertos, 28);
  assert.equal(r.baus.restantes, 0);
});

test('sem VIP, se o servidor recusar a leva, a API cai para 1 em 1 e termina', async () => {
  // servidor rejeita qualquer n>1 (como um dia de limite do "Abrir 10" estourado): abre 1 a 1
  const chamadas = [];
  const servidor = { chests: { branco: 3, azul: 0, dourado: 0, vermelho: 0 } };
  const V = {
    ACCT: () => ({ user: { uid: 'u1' } }),
    S: () => ({ dchests: [] }),
    vipOn: () => false,
    read: async () => servidor,
    mkCall: async (nome, args) => {
      if (args.n > 1) throw new Error('Abrir vários baús de uma vez é vantagem do VIP.');
      chamadas.push([args.k, args.n]);
      return { res: [{ sold: false, obj: { r: 2 } }] };
    },
    mkSync: async () => {}, renderTop() {}, renderPanel() {},
  };
  const { api } = montarJogo({ V });
  const r = resultadoVazio();
  await api.abrirBaus(r);
  assert.deepEqual(chamadas, [['branco', 1], ['branco', 1], ['branco', 1]]);
  assert.equal(r.baus.abertos, 3);
  assert.equal(r.baus.restantes, 0);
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
