const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ARQUIVO = path.join(__dirname, 'extensaoExemplo3', 'valor-auditor.user.js');
const fonte = fs.readFileSync(ARQUIVO, 'utf8');

// ---- DOM de mentira -------------------------------------------------------
class No {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.dataset = {}; this.style = { cssText: '' }; this.attrs = {}; this._texto = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); }
  appendChild(f) { this.children.push(f); f.parent = this; return f; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  addEventListener() {}
  dispatchEvent() { return true; }
  get textContent() { return this._texto + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this._texto = String(v); this.children = []; }
  // o primeiro filho é o nó de texto (é dele que sai o valor do atributo, antes do <small>)
  get childNodes() { return (this._texto ? [{ nodeValue: this._texto }] : []).concat(this.children); }
  get classList() {
    const cs = (this.attrs.class || '').split(/\s+/).filter(Boolean);
    return { contains: (c) => cs.includes(c) };
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const achados = [];
    const anda = (no) => {
      for (const f of no.children) {
        if (casa(f, sel)) achados.push(f);
        anda(f);
      }
    };
    anda(this);
    return achados;
  }
}
function casaSimples(no, sel) {
  const tag = sel.replace(/\..*$/, '').replace(/^#.*$/, '');
  const classes = (sel.match(/\.([\w-]+)/g) || []).map((c) => c.slice(1));
  const okTag = !tag || no.tagName === tag.toUpperCase();
  const okClasses = classes.every((c) => (no.attrs.class || '').split(/\s+/).includes(c));
  return okTag && okClasses;
}
/** aceita seletor descendente ("ul.agd-stats li"): a última parte casa o nó e as anteriores a ancestralidade */
function casa(no, sel) {
  const partes = sel.trim().split(/\s+/);
  if (!casaSimples(no, partes[partes.length - 1])) return false;
  let pai = no.parent;
  for (let i = partes.length - 2; i >= 0; i--) {
    while (pai && !casaSimples(pai, partes[i])) pai = pai.parent;
    if (!pai) return false;
    pai = pai.parent;
  }
  return true;
}
const body = new No('body');
const documento = {
  body,
  createElement: (t) => new No(t),
  getElementById: () => null,
  querySelector: (sel) => body.querySelector(sel),
  querySelectorAll: (sel) => body.querySelectorAll(sel),
};

// tooltip como o jogo monta (itemTipHtml), e o "handler" do jogo: pointerover em [data-tip]
const TIP = new No('div');
TIP.setAttribute('class', 'stip item');
body.appendChild(TIP); // o jogo pendura o tooltip no body
function htmlDoTip() {
  TIP.textContent = '';
  const itip = TIP.appendChild(new No('div')); itip.setAttribute('class', 'itip r6');
  const cab = itip.appendChild(new No('div')); cab.setAttribute('class', 'itip-h');
  const b = cab.appendChild(new No('b')); b.textContent = 'Espada e Escudo +7';
  const small = cab.appendChild(new No('small')); small.textContent = 'Arma · Supremo';
  const ul = itip.appendChild(new No('ul'));
  // igual ao template do jogo: <li><b>+412</b> Ataque</li>
  for (const [valor, rotulo] of [['+412', 'Ataque'], ['+318', 'Defesa'], ['+9,4%', 'Crítico'], ['', 'Conjunto Espada e Escudo do Bastião: +2 peças']]) {
    const li = ul.appendChild(new No('li'));
    if (valor) { const bb = li.appendChild(new No('b')); bb.textContent = valor; li.appendChild(new No('span')).textContent = ' ' + rotulo; } else li.appendChild(new No('span')).textContent = rotulo;
  }
  const set = itip.appendChild(new No('p')); set.setAttribute('class', 'itip-set'); set.textContent = 'Conjunto Bastião';
  const eq = itip.appendChild(new No('i')); eq.textContent = 'Equipado em Naja · fixo';
  const rodape = itip.appendChild(new No('span')); rodape.setAttribute('class', 'itip-t'); rodape.textContent = 'Clique para trocar ou remover';
  TIP.setAttribute('class', 'stip item on');
}
let ultimaSonda = null;
body.dispatchEvent = (ev) => { if (ev && ev.tipo === 'pointerover') { ultimaSonda = ev.alvo; } return true; };

global.document = documento;
global.PointerEvent = class { constructor(tipo, opcoes) { this.tipo = tipo; Object.assign(this, opcoes || {}); } };
global.window = { __viForcarHost: true, __VI: null };
global.location = { hostname: 'valoridle.com.br' };
global.localStorage = { getItem: () => null, setItem: () => {} };
global.navigator = {};
global.console = console;

// ---- extrai as funções do script -----------------------------------------
const trecho = fonte.slice(fonte.indexOf('  var saida = [];'), fonte.indexOf('  /* ---------- criar conta ---------- */'));
const ns = {};
const RN = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico', 'Supremo'];
const P = () => {};
const carregar = new Function('document', 'PointerEvent', 'RN', 'P', trecho + '\n  return { extrairFichaItem, fichaItem, coletarItens, lerAtributos, numeroDeStat, resgatarCupons, classificarCupom, normalizarCupom };');
const { extrairFichaItem, fichaItem, coletarItens, lerAtributos, numeroDeStat, resgatarCupons, classificarCupom, normalizarCupom } = carregar(documento, global.PointerEvent, RN, P);

// ---- o "jogo" responde ao data-tip ---------------------------------------
const SONDAS = [];
const criarSondaOriginal = documento.createElement.bind(documento);
documento.createElement = (t) => {
  const no = criarSondaOriginal(t);
  if (t === 'div') {
    const setAttr = no.setAttribute.bind(no);
    no.setAttribute = (k, v) => { setAttr(k, v); if (k === 'data-tip') SONDAS.push(no); };
  }
  return no;
};
const anexar = body.appendChild.bind(body);
body.appendChild = (f) => {
  const r = anexar(f);
  if (f.attrs['data-tip']) { global.__sondaAtual = f; htmlDoTip(); }
  return r;
};

htmlDoTip();
const ficha = extrairFichaItem(TIP);
assert.strictEqual(ficha.nome, 'Espada e Escudo +7');
assert.strictEqual(ficha.slot, 'Arma');
assert.strictEqual(ficha.raridade, 'Supremo');
assert.strictEqual(ficha.conjunto, 'Conjunto Bastião');
assert.strictEqual(ficha.equipadoEm, 'Naja · fixo');
assert.deepStrictEqual(ficha.linhas.map((l) => l.valor), ['+412', '+318', '+9,4%', '']);
assert.deepStrictEqual(ficha.linhas.map((l) => l.texto), ['+412 Ataque', '+318 Defesa', '+9,4% Crítico', 'Conjunto Espada e Escudo do Bastião: +2 peças']);
console.log('ficha do item:', JSON.stringify(ficha));

// ---- coletarItens lê o estado e usa o tooltip -----------------------------
const S = { items: [
  { id: 1, r: 6, nm: 'Espada e Escudo', s: 'arma', rf: 7, st: { atk: 412, def: 318 } },
  { id: 2, r: 5, nm: 'Cajado Arcano', s: 'arma' },
  { id: 3, r: 4, nm: 'Peitoral Comum', s: 'mouse' },
] };
const V = { S: () => S };
const itens = coletarItens(V);
assert.strictEqual(itens.inventario, 3);
assert.strictEqual(itens.lista.length, 2, 'só míticos e supremos entram');
assert.strictEqual(itens.n6, 1);
assert.strictEqual(itens.n5, 1);
const supremo = itens.lista[0];
assert.strictEqual(supremo.nome, 'Espada e Escudo +7');
assert.strictEqual(supremo.r, 6);
assert.strictEqual(supremo.refino, 7);
assert.strictEqual(supremo.fonte, 'tooltip do jogo');
assert.strictEqual(supremo.st.atk, 412);
assert.ok(supremo.linhas.length >= 3);
console.log('itens lidos:', JSON.stringify(itens.lista.map((i) => [i.id, i.nome, i.raridade, i.refino, i.linhas.length])));
console.log('OK: ficha do item lida do tooltip do jogo, míticos/supremos filtrados, atributos preservados');

// ---- os 6 atributos do herói (marcação do jogo: heroStatRows) --------------
// <ul class="agd-stats"> com um <li data-tip="atk|def|as|ms|crit|sup"> por atributo:
//   <li class="main" data-tip="atk" data-tipx="Base 42 + 7 dos itens · atributo principal da função">
//     <img><span>Ataque</span><span class="sb"><i class="b1"></i></span><b>49<small>+7</small></b></li>
const detalhe = body.appendChild(new No('div'));
detalhe.setAttribute('class', 'agd-info');
const ulStats = detalhe.appendChild(new No('ul'));
ulStats.setAttribute('class', 'agd-stats hm3-stats');
const STATS_DO_JOGO = [
  ['atk', 'Ataque', '49', '+7', true],
  ['def', 'Defesa', '320', '+18', false],
  ['as', 'Vel. Ataque', '118', null, false],
  ['ms', 'Movimento', '74', null, false],
  ['crit', 'Crítico', '96.5', '+9.4', false],
  ['sup', 'Suporte', '1.234', '+4', false],
];
for (const [chave, rotulo, valor, bonus, principal] of STATS_DO_JOGO) {
  const li = ulStats.appendChild(new No('li'));
  li.setAttribute('class', principal ? 'main' : '');
  li.setAttribute('data-tip', chave);
  li.setAttribute('data-tipx', 'Base 42' + (bonus ? ' + ' + bonus + ' dos itens' : '') + (principal ? ' · atributo principal da função' : ''));
  li.appendChild(new No('img')).setAttribute('src', 'icone.png');
  li.appendChild(new No('span')).textContent = rotulo;
  li.appendChild(new No('span')).setAttribute('class', 'sb');
  const bb = li.appendChild(new No('b'));
  bb.textContent = valor;                                  // nó de texto = valor total
  if (bonus) bb.appendChild(new No('small')).textContent = bonus;  // bônus dos itens
}
const attrs = lerAtributos();
assert.deepStrictEqual(Object.keys(attrs), ['atk', 'def', 'as', 'ms', 'crit', 'sup'], 'os 6 atributos, na ordem do jogo');
assert.strictEqual(attrs.atk.rotulo, 'Ataque');
assert.strictEqual(attrs.atk.valor, 49);
assert.strictEqual(attrs.atk.itens, 7);
assert.strictEqual(attrs.atk.principal, true, 'atributo principal da função vem marcado');
assert.strictEqual(attrs.def.valor, 320);
assert.strictEqual(attrs.def.itens, 18);
assert.strictEqual(attrs.def.principal, false);
assert.strictEqual(attrs.as.valor, 118, 'sem bônus, o valor sai do <b>');
assert.strictEqual(attrs.as.itens, null);
assert.strictEqual(attrs.crit.valor, 96.5, 'decimal com ponto continua decimal');
assert.strictEqual(attrs.crit.itens, 9.4);
assert.strictEqual(attrs.sup.valor, 1234, '"1.234" é milhar, não 1,234');
assert.strictEqual(attrs.sup.itens, 4);
assert.strictEqual(numeroDeStat('1.234,5'), 1234.5);
assert.strictEqual(numeroDeStat('12K'), 12000);
assert.strictEqual(numeroDeStat('2,1M'), 2100000);
assert.strictEqual(numeroDeStat(''), null);
assert.strictEqual(numeroDeStat(null), null);
console.log('atributos do herói:', JSON.stringify(attrs));
ulStats.remove();
assert.strictEqual(lerAtributos(), null, 'detalhe sem a lista de atributos devolve null (não inventa zero)');
console.log('OK: 6 atributos do herói lidos do detalhe (valor total, bônus dos itens, principal)');

// ---- cupons: registrar o que cada conta já resgatou ------------------------
// O jogo normaliza (postCodeNorm) e recusa devolvendo erro na chamada 'mk code'.
(async () => {
  assert.strictEqual(normalizarCupom('beta 3-k'), 'BETA3K');
  assert.strictEqual(normalizarCupom('BEMVINDOVLAD'), 'BEMVINDOVLAD');
  assert.strictEqual(normalizarCupom('abc'), '', 'curto demais é inválido');
  assert.strictEqual(normalizarCupom(''), '');
  assert.strictEqual(classificarCupom('Esse cupom já foi usado.'), 'ja-usado');
  assert.strictEqual(classificarCupom('Código inválido.'), 'invalido');
  assert.strictEqual(classificarCupom('Esta promoção foi encerrada'), 'encerrado');
  assert.strictEqual(classificarCupom('cupom expirado nesse beta'), 'expirado');
  assert.strictEqual(classificarCupom('Deu ruim no servidor'), 'erro');

  const tentativas = [];
  const Vc = {
    mkCall: async (op, args) => {
      tentativas.push(args.code);
      if (args.code === 'BETA2ON') return { ok: 1 };
      if (args.code === 'VALOR') throw new Error('Esse cupom já foi usado.');
      if (args.code === 'BETA3K') throw new Error('Código inválido.');
      throw new Error('Esta promoção foi encerrada');
    },
  };

  // segunda rodada numa conta antiga: o que já foi resgatado nem é tentado de novo
  const mapa = await resgatarCupons(Vc, ['beta-2on', 'VALOR', 'xyz', 'BETA3K'], {
    VALOR2MIL: { r: 'ok', em: 1 },
    BETA2ON: { r: 'ok', em: 1 },
  });
  assert.strictEqual(mapa.tentados, 2, 'só os que faltam são tentados');
  assert.deepStrictEqual(tentativas, ['VALOR', 'BETA3K'], 'cupom já resgatado não gasta requisição');
  assert.strictEqual(mapa.cupons.BETA2ON.r, 'ok', 'o resultado antigo continua no mapa');
  assert.strictEqual(mapa.cupons.VALOR.r, 'ja-usado');
  assert.ok(/já foi usado/.test(mapa.cupons.VALOR.msg), 'guarda o motivo que o jogo deu');
  assert.strictEqual(mapa.cupons.BETA3K.r, 'invalido');
  assert.strictEqual(mapa.novos, 0, 'nenhum cupom novo aceito nesta rodada');
  assert.ok(!mapa.cupons.XYZ, 'código curto demais não entra no mapa');

  // rodada com cupom novo: registra ok e conta os novos
  const tentativas2 = [];
  const Vc2 = { mkCall: async (op, args) => { tentativas2.push(args.code); if (args.code === 'BEMVINDOVLAD') return {}; throw new Error('Esse cupom já foi usado.'); } };
  const mapa2 = await resgatarCupons(Vc2, ['BEMVINDOVLAD', 'VALOR'], {});
  assert.deepStrictEqual(tentativas2, ['BEMVINDOVLAD', 'VALOR']);
  assert.strictEqual(mapa2.cupons.BEMVINDOVLAD.r, 'ok');
  assert.strictEqual(mapa2.cupons.VALOR.r, 'ja-usado');
  assert.strictEqual(mapa2.novos, 1);
  console.log('cupons por conta:', JSON.stringify(mapa2.cupons));
  console.log('OK: cupons classificados (ok/já usado/inválido/encerrado), curtos ignorados e os já resgatados pulados');
})();
