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
function casa(no, sel) {
  const partes = sel.trim().split(/\s+/);
  const ultima = partes[partes.length - 1];
  const tag = ultima.replace(/\..*$/, '').replace(/^#.*$/, '');
  const classes = (ultima.match(/\.([\w-]+)/g) || []).map((c) => c.slice(1));
  const okTag = !tag || no.tagName === tag.toUpperCase();
  const okClasses = classes.every((c) => (no.attrs.class || '').split(/\s+/).includes(c));
  return okTag && okClasses;
}
const body = new No('body');
const documento = {
  body,
  createElement: (t) => new No(t),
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
const trecho = fonte.slice(fonte.indexOf('  function extrairFichaItem('), fonte.indexOf('  /* ---------- pipeline ---------- */'));
const ns = {};
const RN = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico', 'Supremo'];
const P = () => {};
const carregar = new Function('document', 'PointerEvent', 'RN', 'P', trecho + '\n  return { extrairFichaItem, fichaItem, coletarItens };');
const { extrairFichaItem, fichaItem, coletarItens } = carregar(documento, global.PointerEvent, RN, P);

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
