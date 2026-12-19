/** Testes do valor-auto.js: os 4 interruptores (baú, equipar itens, equipar equipe, ovo). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function montar({ salvo = null, baus = { branco: 3, azul: 0, dourado: 0, vermelho: 0 }, dchests = [], vip = true, recusarMulti = false, ovoPronto = false, ec = 0, inc: incIni = [], eg = 0, incMax = null, cartas = [], cupons = {}, codesSalvos = null, itens = [], herois = [], party = [], pvp = {}, vendaRecusada = false, bauDaItem = false, conta = null, timersParados = false, modalNick = false, nickPendente = false, auditor = null } = {}) {
  let bandeja = ec, ovosRaros = eg;
  const inc = incIni.map((x) => ({ ...x }));
  const maxInc = incMax == null ? incIni.length : incMax;
  const log = { mk: [], rk: [], cliques: [], intervalos: [], timeouts: [], outros: [], vendas: [], reciclas: [], leituras: [], logs: [] };
  const estado = { dchests: dchests.map((x) => ({ ...x })), items: itens.map((x) => ({ ...x })), heroes: herois.map((x) => ({ ...x })), party: party.slice(), pvp: { ...pvp }, modalNick: !!modalNick };
  if (nickPendente) estado.prof = { nick: '' };
  // imita a delegação do jogo: change em [data-chg="sellItemR"] grava o filtro; clique em [data-act="sellItems"]
  // vende !eq && !lk && !rf && r <= filtro (mesma regra do ACT.sellItems do jogo)
  const jogo = { sellItemR: 0, dupR: 6 };
  const aoMudar = (el) => { if (el['data-chg'] in jogo) jogo[el['data-chg']] = +el.value; };
  // cópia da dupesToRecycle do jogo (11_panels.js)
  const emUso = (h) => { const p = estado.pvp || {}, t = (l) => Array.isArray(l) && l.includes(h.id); return t(estado.party) || t(p.atk) || t(p.def) || t(estado.gbt) || !!h.ex; };
  const dupes = (lim) => { const nota = (h) => h.r * 1e6 + h.lv * 1e3 + h.b.reduce((a, v) => a + v, 0); const m = {}; for (const h of estado.heroes) if (!m[h.a] || nota(h) > nota(m[h.a])) m[h.a] = h; return estado.heroes.filter((h) => !emUso(h) && !h.lk && m[h.a] !== h && h.r <= lim); };
  const aoClicar = (el) => {
    if (el['data-act'] === 'recycle') {
      const vai = dupes(jogo.dupR);
      log.reciclas.push({ lim: jogo.dupR, ids: vai.map((h) => h.id) });
      log.cliques.push('recicla');
      if (!vendaRecusada) estado.heroes = estado.heroes.filter((h) => !vai.includes(h));
      return;
    }
    if (el['data-act'] !== 'sellItems') return;
    const lim = jogo.sellItemR;
    const vende = estado.items.filter((t) => !t.eq && !t.lk && !(Number.isInteger(t.rf) && t.rf > 0) && t.r <= lim);
    log.vendas.push({ lim, ids: vende.map((t) => t.id) });
    log.cliques.push('venda');
    if (!vendaRecusada) estado.items = estado.items.filter((t) => !vende.includes(t));
  };
  const caixa = cartas.map((c) => ({ ...c }));
  const caixas = {};
  const mem = salvo ? { 'vi-auto-interruptores': JSON.stringify(salvo) } : {};
  if (codesSalvos != null) mem.vi_codes = codesSalvos;
  const filho = () => ({ style: {}, children: [], appendChild(c) { this.children.push(c); }, setAttribute(k, v) { this[k] = v; }, addEventListener(ev, fn) { this['on' + ev] = fn; }, textContent: '', dispatchEvent(ev) { if (ev.type === 'change') aoMudar(this); }, click() { aoClicar(this); }, remove() { this.removido = true; } });
  const body = filho();
  const V = {
    ACCT: () => conta || { user: { uid: 'u1' }, mode: 'firebase' },
    S: () => estado,
    read: async () => { log.leituras.push('state'); return { chests: { ...baus } }; },
    mkCall: async (n, a) => {
      if (n === 'chest') {
        log.mk.push(a.k + ':' + a.n + (a.slot != null ? '@' + a.slot : ''));
        if (recusarMulti && a.n > 1) throw new Error('Abrir vários baús de uma vez é vantagem do VIP');
        if (bauDaItem) for (let i = 0; i < a.n; i++) estado.items.push({ id: 100 + i, r: 2 });
        return { res: Array.from({ length: a.n }, () => ({ sold: false, obj: { r: 2 } })) };
      }
      log.outros.push(n + (a && a.k ? ':' + a.k : '') + (a && a.code ? ':' + a.code : '') + (a && a.id != null ? ':' + a.id : ''));
      if (n === 'post') return { post: caixa.map((c) => ({ ...c })) };
      if (n === 'postGet') { const c = caixa.find((x) => x.id === a.id); if (c) c.got = true; return {}; }
      if (n === 'code') { const r = cupons[a.code] || 'ok'; if (r !== 'ok') throw new Error(r); return {}; }
      return {};
    },
    rkCall: async (n, a) => {
      log.rk.push(a.op + (a.n ? ':' + a.n : '') + (a.op === 'hatch' ? ':' + a.i : ''));
      const pt = () => ({ now: 100, next: { comum: ovoPronto ? 50 : 999 }, inc: inc.map((x) => ({ ...x })), incMax: maxInc, eg: ovosRaros, ec: bandeja });
      if (a.op === 'open') { bandeja -= a.n; return { pt: pt() }; }
      if (a.op === 'egg') { bandeja += 1; return { pt: pt() }; }
      if (a.op === 'hatch') { inc.splice(a.i, 1); return { pt: pt() }; }
      if (a.op === 'inc') { ovosRaros -= 1; inc.push({ ok: false, end: 9999 }); return { pt: pt() }; }
      return { pt: pt() };
    },
    mkSync: async () => {}, renderTop() {}, renderPanel() {},
  };
  if (vip !== null) V.vipOn = () => vip;
  const doc = {
    body,
    createElement: () => filho(),
    createTextNode: (t) => ({ t }),
    querySelector: (sel) => {
      if (sel === '#modalBox.m-nick' || sel === '#nickF') return estado.modalNick ? { click() {} } : null;
      const m = /data-act="(\w+)"/.exec(sel);
      return m ? { click() { log.cliques.push(m[1]); } } : null;
    },
  };
  const ctx = {
    window: { __VI: V },
    document: doc,
    localStorage: { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; } },
    console: { log: (...a) => log.logs.push(a.join(' ')) },
    Date, Promise, JSON, Number, Event: class { constructor(type, o) { this.type = type; this.bubbles = !!(o && o.bubbles); } },
    setTimeout: (fn, ms) => { log.timeouts.push({ fn, ms }); return timersParados ? 0 : setTimeout(fn, 0); },
    setInterval: (fn, ms) => { log.intervalos.push({ fn, ms }); return 0; },
  };
  if (auditor) ctx.window.__viAuditor = auditor;
  vm.runInNewContext(fs.readFileSync(__dirname + '/valor-auto.js', 'utf8'), ctx);
  const checks = () => (body.children[0] ? body.children[0].children : []).flatMap((c) => c.children || []).filter((c) => c['data-vi-auto']);
  const seletor = (k = 'limpar') => (body.children[0] ? body.children[0].children : []).flatMap((c) => c.children || []).find((c) => c['data-vi-auto-ate'] === k);
  return { cfg: ctx.window.__AUTO, log, mem, checks, body, estado, seletor };
}
const pausa = () => new Promise((z) => setTimeout(z, 40));
const varrerBaus = async (t) => { t.log.intervalos.find((x) => x.ms === 30000).fn(); await pausa(); };

test('prévia local (uid "local") não liga o auto nem agenda ciclos', () => {
  const t = montar({ conta: { mode: 'local', user: { uid: 'local', provider: 'local', email: '' } }, timersParados: true });
  assert.deepEqual(t.log.mk, []);
  assert.deepEqual(t.log.cliques, []);
  assert.equal(t.log.intervalos.length, 0, 'não agenda ciclos de baú/ovo/rotina');
  assert.equal(t.log.timeouts.length, 1, 'só tenta de novo esperando a conta real aparecer');
  assert.equal(t.log.timeouts[0].ms, 800);
});

test('tudo ligado por padrão: abre baú, depois equipa equipe e itens', async () => {
  const t = montar();
  await pausa(); await pausa();
  assert.deepEqual(t.log.mk, ['branco:3']);
  assert.deepEqual(t.log.cliques, ['bestTeam', 'bestItems']);
});

test('o painel mostra os 10 interruptores', () => {
  const t = montar();
  assert.deepEqual(t.checks().map((c) => c['data-vi-auto']), ['baus', 'equiparItens', 'equiparEquipe', 'ovos', 'incubadora', 'diario', 'correio', 'cupons', 'limpar', 'reciclar']);
  assert.deepEqual(t.checks().filter((c) => !c.checked).map((c) => c['data-vi-auto']), [], 'todos nascem ligados, cupons também');
});

test('interruptor de baú desligado: não abre nada no ciclo de 30 s', async () => {
  const t = montar({ salvo: { baus: false } });
  await pausa(); await pausa();
  t.log.mk.length = 0;
  await varrerBaus(t);
  assert.deepEqual(t.log.mk, []);
});

test('só itens ligado: clica em bestItems e não em bestTeam', async () => {
  const t = montar({ salvo: { equiparEquipe: false } });
  await pausa(); await pausa();
  assert.deepEqual(t.log.cliques, ['bestItems']);
});

test('só equipe ligada: clica em bestTeam e não em bestItems', async () => {
  const t = montar({ salvo: { equiparItens: false } });
  await pausa(); await pausa();
  assert.deepEqual(t.log.cliques, ['bestTeam']);
});

test('equipar desligado nos dois: abre baú mas não clica em nada', async () => {
  const t = montar({ salvo: { equiparItens: false, equiparEquipe: false } });
  await pausa(); await pausa();
  assert.deepEqual(t.log.mk, ['branco:3']);
  assert.deepEqual(t.log.cliques, []);
});

test('ovo: ligado coleta o ovo pronto; desligado nem consulta', async () => {
  const on = montar({ ovoPronto: true, salvo: { baus: false } });
  await pausa(); await pausa();
  assert.ok(on.log.rk.includes('egg'));
  const off = montar({ ovoPronto: true, salvo: { baus: false, ovos: false, incubadora: false } });
  await pausa(); await pausa();
  assert.deepEqual(off.log.rk, []);
});

test('mexer no interruptor muda a config e grava (vale de novo ao reabrir)', async () => {
  const t = montar();
  const cx = t.checks().find((c) => c['data-vi-auto'] === 'ovos');
  cx.checked = false; cx.onchange();
  assert.equal(t.cfg.ovos, false);
  assert.equal(JSON.parse(t.mem['vi-auto-interruptores']).ovos, false);
  const de_novo = montar({ salvo: JSON.parse(t.mem['vi-auto-interruptores']) });
  assert.equal(de_novo.cfg.ovos, false);
  assert.equal(de_novo.checks().find((c) => c['data-vi-auto'] === 'ovos').checked, false);
});

test('ovo comum: coleta e depois ABRE a bandeja em levas de até 10', async () => {
  const t = montar({ ovoPronto: true, ec: 11, salvo: { baus: false } });
  await pausa(); await pausa(); await pausa();
  // 11 na bandeja + 1 coletado = 12 → abre 10 e depois 2
  assert.deepEqual(t.log.rk.filter((x) => /^(egg|open)/.test(x)), ['egg', 'open:10', 'open:2']);
  assert.deepEqual(t.log.cliques, ['bestTeam', 'bestItems'], 'equipa depois de abrir os ovos');
});

test('ovo: bandeja cheia sem ovo novo a coletar também é aberta', async () => {
  const t = montar({ ovoPronto: false, ec: 4, salvo: { baus: false } });
  await pausa(); await pausa(); await pausa();
  assert.deepEqual(t.log.rk.filter((x) => /^(egg|open)/.test(x)), ['open:4']);
});

test('ovo: incubadora com ovo "ok" (pronto) é chocada', async () => {
  const t = montar({ inc: [{ ok: true, end: 9999 }, { ok: false, end: 9999 }], salvo: { baus: false, ovos: false } });
  await pausa(); await pausa(); await pausa();
  assert.deepEqual(t.log.rk.filter((x) => x.startsWith('hatch')), ['hatch:0']);
});

test('ovo: com os dois interruptores desligados não consulta nada', async () => {
  const t = montar({ ec: 5, inc: [{ ok: true, end: 1 }], salvo: { baus: false, ovos: false, incubadora: false } });
  await pausa(); await pausa(); await pausa();
  assert.deepEqual(t.log.rk, []);
});

test('incubadora: choca o pronto e já põe os ovos raros nas vagas livres', async () => {
  // 2 vagas ocupadas (1 pronta), 3 vagas livres e 4 ovos raros: choca 1 e depois enche as vagas
  const t = montar({ inc: [{ ok: true, end: 1 }, { ok: false, end: 9999 }], incMax: 5, eg: 4, salvo: { baus: false, ovos: false } });
  await pausa(); await pausa(); await pausa(); await pausa();
  const ops = t.log.rk.filter((x) => /^(hatch|inc)/.test(x));
  assert.deepEqual(ops, ['hatch:0', 'inc', 'inc', 'inc', 'inc'], 'choca e depois enche as 4 vagas livres');
  assert.deepEqual(t.log.cliques, ['bestTeam', 'bestItems'], 'equipa depois de chocar');
});

test('incubadora: sem ovo raro e nada pronto não faz nada', async () => {
  const t = montar({ inc: [{ ok: false, end: 9999 }], incMax: 2, eg: 0, salvo: { baus: false, ovos: false } });
  await pausa(); await pausa(); await pausa();
  assert.deepEqual(t.log.rk.filter((x) => /^(hatch|inc)/.test(x)), []);
});

test('incubadora desligada: não põe nem choca, mas o ovo comum segue', async () => {
  const t = montar({ ec: 3, inc: [{ ok: true, end: 1 }], eg: 2, incMax: 3, salvo: { baus: false, incubadora: false } });
  await pausa(); await pausa(); await pausa();
  assert.deepEqual(t.log.rk.filter((x) => /^(hatch|inc)/.test(x)), []);
  assert.ok(t.log.rk.includes('open:3'));
});

const TODOS_OFF = { v: 2, baus: false, ovos: false, incubadora: false, diario: false, correio: false, cupons: false, reciclar: false };
const rotina = async () => { await pausa(); await pausa(); await pausa(); await pausa(); await pausa(); };

test('diário: coleta presentes d/w/m, login e redes sociais; desligado não faz nada', async () => {
  const on = montar({ salvo: { ...TODOS_OFF, diario: true } });
  await rotina();
  assert.deepEqual(on.log.outros, ['freeGet:d', 'freeGet:w', 'freeGet:m', 'login', 'social:dc', 'social:ig', 'social:tt', 'social:x']);
  const off = montar({ salvo: TODOS_OFF });
  await rotina();
  assert.deepEqual(off.log.outros, []);
});

test('correio: pega só as cartas ainda não pegas e depois abre os baús que vieram', async () => {
  const t = montar({ salvo: { ...TODOS_OFF, correio: true, baus: true }, cartas: [{ id: 'a', got: false }, { id: 'b', got: true }, { id: 'c', got: false }] });
  await rotina();
  assert.deepEqual(t.log.outros.filter((x) => x.startsWith('postGet')), ['postGet:a', 'postGet:c']);
  assert.ok(t.log.mk.length >= 1, 'varreu os baús depois de pegar as cartas');
});

test('correio desligado não consulta a caixa', async () => {
  const t = montar({ salvo: TODOS_OFF, cartas: [{ id: 'a', got: false }] });
  await rotina();
  assert.deepEqual(t.log.outros, []);
});

test('cupons: nascem ligados; um false salvo pela versão antiga não vale, um desligado agora vale', () => {
  assert.equal(montar().cfg.cupons, true);
  assert.equal(montar({ salvo: { baus: true, cupons: false } }).cfg.cupons, true, 'save antigo (sem v) volta a ligar');
  assert.equal(montar({ salvo: { v: 2, cupons: false } }).cfg.cupons, false, 'desligado na versão nova fica desligado');
});

test('cupons: desligados não resgatam; ligados resgatam cada código uma vez por conta', async () => {
  const desligado = montar({ salvo: { ...TODOS_OFF } });
  await rotina();
  assert.deepEqual(desligado.log.outros.filter((x) => x.startsWith('code')), []);

  const t = montar({ salvo: { ...TODOS_OFF, cupons: true }, codesSalvos: 'NOVO1', cupons: { VALOR: 'Você já usou esse código.', BETA3K: 'Código inválido.' } });
  await rotina();
  const codes = t.log.outros.filter((x) => x.startsWith('code')).map((x) => x.split(':')[1]);
  assert.ok(codes.includes('NOVO1') && codes.includes('BETA2ON'), 'junta os códigos salvos aos padrão');
  assert.equal(new Set(codes).size, codes.length, 'cada código só uma vez');
  const feitos = JSON.parse(t.mem['vi-auto-cupons:u1']);
  assert.equal(feitos.NOVO1.r, 'ok');
  assert.equal(feitos.VALOR.r, 'final', 'resposta final do jogo fica guardada');
  // uma segunda passada não repete nenhum código
  const antes = t.log.outros.length;
  t.log.intervalos.find((x) => x.ms === 300000).fn();
  await rotina();
  assert.equal(t.log.outros.filter((x) => x.startsWith('code')).length, codes.length);
  void antes;
});

test('cupons: bloqueio "Espere 1 hora" interrompe a rodada e não marca o código como feito', async () => {
  const t = montar({ salvo: { ...TODOS_OFF, cupons: true }, codesSalvos: 'AAA BBB', cupons: { AAA: 'Muitos códigos errados. Espere 1 hora…' } });
  await rotina();
  const codes = t.log.outros.filter((x) => x.startsWith('code')).map((x) => x.split(':')[1]);
  assert.deepEqual(codes, ['AAA'], 'parou no primeiro bloqueio');
  assert.equal((JSON.parse(t.mem['vi-auto-cupons:u1'] || '{}')).AAA, undefined);
});

test('os interruptores novos também gravam e voltam ao reabrir', async () => {
  const t = montar();
  const cx = t.checks().find((c) => c['data-vi-auto'] === 'cupons');
  cx.checked = true; cx.onchange();
  const salvo = JSON.parse(t.mem['vi-auto-interruptores']);
  assert.equal(salvo.cupons, true);
  const de_novo = montar({ salvo });
  assert.equal(de_novo.cfg.cupons, true);
});

/* ---------- limpar inventário ---------- */
const ITENS = [
  { id: 1, r: 0 }, { id: 2, r: 2 }, { id: 3, r: 3 },           // Comum, Raro, Épico → vendem
  { id: 4, r: 4 }, { id: 5, r: 5 }, { id: 6, r: 6 },           // Lendário, Mítico, Supremo → ficam
  { id: 7, r: 1, eq: 12 }, { id: 8, r: 2, lk: true }, { id: 9, r: 3, rf: 2 }, // equipado, bloqueado, refinado → ficam
];
const limparAgora = async (t) => { t.log.intervalos.find((x) => x.ms === 60000).fn(); await pausa(); await new Promise((z) => setTimeout(z, 1600)); };

test('limpar: nasce ligado em Épico e o seletor mostra Épico', () => {
  const t = montar();
  assert.equal(t.cfg.limpar, true);
  assert.equal(t.cfg.limparAte, 3);
  assert.equal(t.seletor().value, '3');
  assert.deepEqual(t.seletor().children.map((o) => o.textContent), ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico', 'Supremo']);
});

test('limpar: vende Épico para baixo pela venda do jogo e conserva o resto', async () => {
  const t = montar({ salvo: { ...TODOS_OFF }, itens: ITENS });
  await limparAgora(t);
  assert.deepEqual(t.log.vendas, [{ lim: 3, ids: [1, 2, 3] }]);
  assert.deepEqual(t.estado.items.map((x) => x.id), [4, 5, 6, 7, 8, 9]);
});

test('limpar: escolher Raro no seletor grava e passa a vender só até Raro', async () => {
  const t = montar({ salvo: { ...TODOS_OFF }, itens: ITENS });
  const sel = t.seletor();
  sel.value = '2'; sel.onchange();
  assert.equal(JSON.parse(t.mem['vi-auto-interruptores']).limparAte, 2);
  await limparAgora(t);
  assert.deepEqual(t.log.vendas, [{ lim: 2, ids: [1, 2] }]);
  assert.equal(montar({ salvo: JSON.parse(t.mem['vi-auto-interruptores']) }).cfg.limparAte, 2, 'vale de novo ao reabrir');
});

test('limpar: nada a vender não aciona o jogo; desligado também não', async () => {
  const vazio = montar({ salvo: { ...TODOS_OFF }, itens: [{ id: 4, r: 4 }, { id: 7, r: 0, eq: 3 }] });
  await limparAgora(vazio);
  assert.deepEqual(vazio.log.vendas, []);
  const off = montar({ salvo: { ...TODOS_OFF, limpar: false }, itens: ITENS });
  await limparAgora(off);
  assert.deepEqual(off.log.vendas, []);
});

test('limpar: se o jogo recusar a venda, pausa em vez de insistir a cada ciclo', async () => {
  const t = montar({ salvo: { ...TODOS_OFF }, itens: ITENS, vendaRecusada: true });
  await limparAgora(t);
  await limparAgora(t);
  assert.equal(t.log.vendas.length, 1, 'tentou uma vez e pausou');
});

test('limpar: depois de abrir baús, equipa e em seguida vende o que caiu', async () => {
  // inventário começa sem nada vendável; o baú traz 3 itens Raros
  const t = montar({ itens: [{ id: 4, r: 4 }], bauDaItem: true });
  await new Promise((z) => setTimeout(z, 1800));
  assert.deepEqual(t.log.cliques, ['bestTeam', 'bestItems', 'venda'], 'equipa antes de vender');
  assert.deepEqual(t.log.vendas.map((v) => v.ids), [[100, 101, 102]]);
  assert.deepEqual(t.estado.items.map((x) => x.id), [4]);
});

/* ---------- reciclar heróis duplicados ---------- */
const H = (id, a, r, extra = {}) => ({ id, a, r, lv: 1, b: [10, 10, 10, 10, 10, 10], ...extra });
const HEROIS = [
  H(1, 7, 3), H(2, 7, 2), H(3, 7, 0),                    // agente 7: fica o Épico (1); Raro e Comum reciclam
  H(4, 8, 5), H(5, 8, 3), H(6, 8, 4),                    // agente 8: fica o Mítico (4); Épico (5) recicla, Lendário (6) passa do limite
  H(7, 9, 1), H(8, 9, 1, { lk: true }), H(9, 9, 1, { lv: 5 }), // agente 9: fica o nível 5 (9); bloqueado (8) fica; 7 recicla
  H(10, 10, 2), H(11, 10, 2, { b: [1, 1, 1, 1, 1, 1] }), // agente 10: fica o de mais atributo (10); 11 está na equipe → fica
  H(12, 11, 2), H(13, 11, 2, { b: [1, 1, 1, 1, 1, 1], ex: 1 }), // 13 em expedição → fica
  H(14, 12, 2), H(15, 12, 2, { b: [1, 1, 1, 1, 1, 1] }), // 15 na defesa do PvP → fica
  H(16, 13, 4),                                           // único, sem duplicata
];
const OFF_MENOS_RECICLA = { ...TODOS_OFF, limpar: false, reciclar: true };

test('reciclar: nasce ligado em Épico e o seletor próprio mostra Épico', () => {
  const t = montar();
  assert.equal(t.cfg.reciclar, true);
  assert.equal(t.cfg.reciclarAte, 3);
  assert.equal(t.seletor('reciclar').value, '3');
});

test('reciclar: só duplicatas até Épico; a melhor cópia, em uso e bloqueados ficam', async () => {
  const t = montar({ salvo: OFF_MENOS_RECICLA, herois: HEROIS, party: [11], pvp: { def: [15] } });
  await limparAgora(t);
  assert.deepEqual(t.log.reciclas, [{ lim: 3, ids: [2, 3, 5, 7] }]);
  assert.deepEqual(t.estado.heroes.map((h) => h.id), [1, 4, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual(t.log.vendas, [], 'limpar desligado não vende itens');
});

test('reciclar: trocar para Raro grava e passa a valer, separado do filtro de itens', async () => {
  const t = montar({ salvo: OFF_MENOS_RECICLA, herois: HEROIS });
  const sel = t.seletor('reciclar');
  sel.value = '2'; sel.onchange();
  const salvo = JSON.parse(t.mem['vi-auto-interruptores']);
  assert.equal(salvo.reciclarAte, 2);
  assert.equal(salvo.limparAte, 3, 'o filtro de itens não mexe');
  await limparAgora(t);
  assert.deepEqual(t.log.reciclas.map((r) => r.lim), [2]);
  assert.ok(!t.log.reciclas[0].ids.includes(5), 'o Épico duplicado agora fica');
});

test('reciclar: sem duplicata no limite não aciona o jogo; desligado também não', async () => {
  const sem = montar({ salvo: OFF_MENOS_RECICLA, herois: [H(1, 7, 3), H(2, 8, 2)] });
  await limparAgora(sem);
  assert.deepEqual(sem.log.reciclas, []);
  const off = montar({ salvo: { ...TODOS_OFF, limpar: false }, herois: HEROIS });
  await limparAgora(off);
  assert.deepEqual(off.log.reciclas, []);
});

test('reciclar: jogo recusou → pausa em vez de insistir', async () => {
  const t = montar({ salvo: OFF_MENOS_RECICLA, herois: HEROIS, vendaRecusada: true });
  await limparAgora(t);
  await limparAgora(t);
  assert.equal(t.log.reciclas.length, 1);
});

test('limpar e reciclar juntos: itens primeiro, depois heróis', async () => {
  const t = montar({ salvo: { ...TODOS_OFF, limpar: true, reciclar: true }, itens: ITENS, herois: HEROIS });
  await limparAgora(t); await new Promise((z) => setTimeout(z, 1600));
  assert.deepEqual(t.log.cliques, ['venda', 'recicla']);
});

/* ---------- conta presa na tela "Escolha seu nick" ---------- */

test('modal de nick pendente: auto não liga nem lê state; pede ao auditor e só liga depois do nick', async () => {
  let resolverNick;
  let chamadas = 0;
  let t;
  const auditor = {
    garantirNick: () => {
      chamadas += 1;
      return new Promise((res) => { resolverNick = res; });
    },
  };
  t = montar({
    modalNick: true,
    nickPendente: true,
    auditor,
    timersParados: true,
    salvo: { ...TODOS_OFF, baus: true },
  });
  await pausa();
  assert.equal(chamadas, 1, 'pediu ao auditor para resolver o nick');
  assert.equal(typeof resolverNick, 'function');
  assert.equal(t.log.intervalos.length, 0, 'não ligou enquanto o nick não foi resolvido');
  assert.deepEqual(t.log.leituras, [], 'não leu state (evita Missing or insufficient permissions)');
  assert.deepEqual(t.log.mk, [], 'não abriu baús sem nick');
  assert.ok(!t.log.logs.some((l) => /auto ligado/.test(l)), 'não anunciou auto ligado');

  t.estado.modalNick = false;
  t.estado.prof.nick = 'Jogador1';
  resolverNick({ ok: true, nick: 'Jogador1' });
  await pausa();
  assert.ok(t.log.intervalos.length > 0, 'ligou depois que o nick foi resolvido');
  assert.ok(t.log.logs.some((l) => /auto ligado/.test(l)));
});

test('auditor resolve o nick e o auto entra em operação normalmente', async () => {
  let chamadas = 0;
  let t;
  const auditor = {
    garantirNick: async () => {
      chamadas += 1;
      t.estado.modalNick = false;
      t.estado.prof = { nick: 'Jogador1' };
      return { ok: true, nick: 'Jogador1' };
    },
  };
  t = montar({
    modalNick: true,
    nickPendente: true,
    auditor,
    salvo: { ...TODOS_OFF, baus: true },
  });
  await pausa(); await pausa(); await pausa();
  assert.equal(chamadas, 1);
  assert.ok(t.log.leituras.includes('state'), 'depois do nick leu o state');
  assert.deepEqual(t.log.mk, ['branco:3'], 'abriu os baús');
  assert.ok(t.log.logs.some((l) => /auto ligado/.test(l)));
  assert.ok(!t.log.logs.some((l) => /nick: /.test(l)), 'sem erro de nick no log');
});

test('auditor não consegue resolver o nick: auto fica adiado com erro claro e sem chamar a API', async () => {
  let chamadas = 0;
  const auditor = {
    garantirNick: async () => {
      chamadas += 1;
      return { ok: false, erro: 'conta presa no nick: Esse nick não pode ser usado.' };
    },
  };
  const t = montar({
    modalNick: true,
    nickPendente: true,
    auditor,
    timersParados: true,
    salvo: { ...TODOS_OFF, baus: true },
  });
  await pausa(); await pausa();
  assert.equal(chamadas, 1);
  assert.equal(t.log.intervalos.length, 0, 'não ligou o auto');
  assert.deepEqual(t.log.leituras, [], 'não leu state');
  assert.deepEqual(t.log.mk, [], 'não abriu baús');
  assert.ok(t.log.logs.some((l) => /nick: conta presa no nick/.test(l)), 'explicou o motivo no log');
  assert.ok(t.log.timeouts.some((x) => x.ms === 4000), 'agendou nova tentativa');
});

test('auto já ligado: se a conta cair no modal de nick, o ciclo de baús para e chama o auditor sem ler state', async () => {
  let chamadas = 0;
  const auditor = {
    garantirNick: async () => {
      chamadas += 1;
      return { ok: false, erro: 'conta presa no nick: recusado' };
    },
  };
  const t = montar({ auditor, salvo: { ...TODOS_OFF, baus: true } });
  await pausa(); await pausa();
  assert.ok(t.log.leituras.includes('state'));
  assert.deepEqual(t.log.mk, ['branco:3']);
  t.log.leituras.length = 0;
  t.log.mk.length = 0;
  t.log.logs.length = 0;

  t.estado.modalNick = true;
  t.estado.prof = { nick: '' };
  const cicloBaus = t.log.intervalos.find((x) => x.ms === 30000);
  assert.ok(cicloBaus, 'ciclo de baús agendado');
  cicloBaus.fn();
  await pausa(); await pausa();
  assert.equal(chamadas, 1, 'pediu ao auditor para resolver o nick');
  assert.deepEqual(t.log.leituras, [], 'não leu state com nick pendente');
  assert.deepEqual(t.log.mk, [], 'não abriu baús com nick pendente');
  assert.ok(t.log.logs.some((l) => /nick: conta presa no nick/.test(l)));
});

test('baús sem VIP: abre um por vez (n=1), sem erro de vantagem VIP', async () => {
  const t = montar({ vip: false, baus: { branco: 3, azul: 2, dourado: 0, vermelho: 0 }, salvo: { ...TODOS_OFF, baus: true } });
  await pausa(); await pausa(); await pausa();
  assert.deepEqual(t.log.mk, ['branco:1', 'branco:1', 'branco:1', 'azul:1', 'azul:1']);
  assert.ok(!t.log.logs.some((l) => /ERRO|vantagem do VI/.test(l)), 'sem erro no log');
});

test('baús sem VIP: masmorra também abre um por vez', async () => {
  const t = montar({ vip: false, baus: { branco: 0, azul: 0, dourado: 0, vermelho: 0 }, dchests: [{ c: 'azul', slot: 2 }, { c: 'azul', slot: 2 }], salvo: { ...TODOS_OFF, baus: true } });
  await pausa(); await pausa(); await pausa();
  assert.deepEqual(t.log.mk, ['azul:1@2', 'azul:1@2']);
  assert.ok(!t.log.logs.some((l) => /ERRO|vantagem do VI/.test(l)));
});

test('baús com VIP: abre em lote (n = quantidade)', async () => {
  const t = montar({ vip: true, baus: { branco: 3, azul: 2, dourado: 0, vermelho: 0 }, salvo: { ...TODOS_OFF, baus: true } });
  await pausa(); await pausa(); await pausa();
  assert.deepEqual(t.log.mk, ['branco:3', 'azul:2']);
});

test('baús: se vipOn não existe e servidor recusa lote, cai para unitário sem logar ERRO', async () => {
  const t = montar({ vip: null, recusarMulti: true, baus: { branco: 3, azul: 0, dourado: 0, vermelho: 0 }, salvo: { ...TODOS_OFF, baus: true } });
  await pausa(); await pausa(); await pausa();
  assert.deepEqual(t.log.mk, ['branco:3', 'branco:1', 'branco:1', 'branco:1']);
  assert.ok(!t.log.logs.some((l) => /ERRO|vantagem do VI/.test(l)));
});
