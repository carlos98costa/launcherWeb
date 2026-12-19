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
  const atributos = [...String(sel).matchAll(/\[([\w-]+)(?:=(?:"([^"]*)"|([^\]]+)))?\]/g)];
  const limpo = String(sel).replace(/\[[^\]]*\]/g, '');
  const id = (limpo.match(/#([\w-]+)/) || [])[1];
  const tag = limpo.replace(/\..*$/, '').replace(/^#.*$/, '').replace(/#.*$/, '');
  const classes = (limpo.match(/\.([\w-]+)/g) || []).map((c) => c.slice(1));
  const okTag = !tag || no.tagName === tag.toUpperCase();
  const okClasses = classes.every((c) => (no.attrs.class || '').split(/\s+/).includes(c));
  const okId = !id || no.attrs.id === id;
  const okAttrs = atributos.every((casou) => {
    const chave = casou[1];
    const alvo = casou[2] !== undefined ? casou[2] : casou[3];
    const valor = no.attrs[chave];
    if (alvo === undefined) return valor !== undefined && valor !== null;
    return String(valor) === String(alvo);
  });
  return okTag && okClasses && okId && okAttrs;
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
  getElementById: (id) => body.querySelectorAll('#' + id)[0] || null,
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
global.localStorage = {
  length: 1,
  key: (i) => (i === 0 ? 'valor-idle-save-v1:UID_TESTE' : null),
  getItem: () => null,
  setItem: () => {},
};
global.navigator = {};
global.console = console;

// ---- extrai as funções do script -----------------------------------------
const trecho = fonte.slice(fonte.indexOf('  var CUPONS ='), fonte.indexOf('  /* ---------- gancho para o launcher ---------- */'));
const ns = {};
const RN = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico', 'Supremo'];
const P = () => {};
const carregar = new Function('document', 'PointerEvent', 'RN', 'P', trecho + '\n  return { emPreviaLocal, extrairFichaItem, fichaItem, coletarItens, lerAtributos, numeroDeStat, resgatarCupons, classificarCupom, classificarResgate, normalizarCupom, sessaoDaAba, auditarDoSave, lerSaves, potencialDoHeroi, toastsLidos, limparToasts, caixaVisivel, cuidarDaConta, botaoDeBau, bausRestantes, limiteDeRede };');
const { emPreviaLocal, extrairFichaItem, fichaItem, coletarItens, lerAtributos, numeroDeStat, resgatarCupons, classificarCupom, classificarResgate, normalizarCupom, sessaoDaAba, auditarDoSave, lerSaves, potencialDoHeroi, toastsLidos, limparToasts, caixaVisivel, cuidarDaConta, botaoDeBau, bausRestantes, limiteDeRede } = carregar(documento, global.PointerEvent, RN, P);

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
// O jogo normaliza (postCodeNorm: maiúsculas, só letras/números, 4 a 24) e responde
// por aviso na tela (#toasts): "Código aceito! O prêmio chegou no seu Correio." ou
// uma das recusas ("Você já usou esse código.", "Esse código já venceu.", …).
assert.strictEqual(normalizarCupom('beta 3-k'), 'BETA3K');
assert.strictEqual(normalizarCupom('BEMVINDOVLAD'), 'BEMVINDOVLAD');
assert.strictEqual(normalizarCupom('abc'), '', 'curto demais é inválido');
assert.strictEqual(normalizarCupom(''), '');
assert.strictEqual(classificarResgate('Código aceito! O prêmio chegou no seu Correio.'), 'ok');
assert.strictEqual(classificarResgate('Você já usou esse código.'), 'ja-usado');
assert.strictEqual(classificarResgate('Esse código já foi usado por todo mundo que podia.'), 'esgotado');
assert.strictEqual(classificarResgate('Esse código já venceu.'), 'expirado');
assert.strictEqual(classificarResgate('Código inválido.'), 'invalido');
assert.strictEqual(classificarResgate('Muitos códigos errados. Espere 1 hora para tentar de novo.'), 'bloqueado');
assert.strictEqual(classificarResgate(''), 'sem-resposta', 'sem aviso do jogo não é erro nem sucesso');
assert.strictEqual(classificarResgate('Deu ruim no servidor'), 'erro');

(async () => {
  // ---- o Correio de mentira: o campo de código e o aviso que o jogo daria -----
  const RESP = {
    BEMVINDOVLAD: 'Código aceito! O prêmio chegou no seu Correio.',
    VALOR: 'Você já usou esse código.',
    BETA3K: 'Código inválido.',
    LIMITE: 'Esse código já foi usado por todo mundo que podia.',
    ESPERA: 'Muitos códigos errados. Espere 1 hora para tentar de novo.',
  };
  const digitados = [];
  const toasts = documento.createElement('div');
  toasts.setAttribute('id', 'toasts');
  documento.body.appendChild(toasts);
  const caixa = documento.createElement('div');
  caixa.setAttribute('id', 'modalBox');
  caixa.setAttribute('class', 'modal-box m-post');
  const campo = documento.createElement('input');
  campo.setAttribute('id', 'postCodeIn');
  const envia = documento.createElement('button');
  envia.setAttribute('data-act', 'postCode');
  envia.click = () => {
    digitados.push(campo.value);
    const aviso = documento.createElement('div');
    aviso.setAttribute('class', 'toast');
    aviso.textContent = RESP[campo.value] || 'Código inválido.';
    toasts.appendChild(aviso);
  };
  caixa.appendChild(campo);
  caixa.appendChild(envia);
  documento.body.appendChild(caixa);
  // o correio já está aberto nesta tela de mentira
  assert.ok(caixaVisivel('m-post'), 'a caixa do correio aparece como visível');
  assert.deepStrictEqual(toastsLidos().length, 0, 'nenhum aviso ainda');

  const mapa = await resgatarCupons(['beta-2on', 'VALOR', 'BETA3K', 'LIMITE', 'xyz'], {
    VALOR2MIL: { r: 'ok', em: 1 },
    BETA2ON: { r: 'ok', em: 1 },
  });
  assert.deepStrictEqual(digitados, ['VALOR', 'BETA3K', 'LIMITE'], 'cupom já resgatado não é digitado de novo');
  assert.strictEqual(mapa.tentados, 3);
  assert.strictEqual(mapa.cupons.VALOR.r, 'ja-usado');
  assert.ok(/já usou/.test(mapa.cupons.VALOR.msg), 'guarda o aviso que o jogo deu');
  assert.strictEqual(mapa.cupons.BETA3K.r, 'invalido');
  assert.strictEqual(mapa.cupons.LIMITE.r, 'esgotado');
  assert.strictEqual(mapa.cupons.BETA2ON.r, 'ok', 'o resultado antigo continua no mapa');
  assert.ok(!mapa.cupons.XYZ, 'código curto demais não entra no mapa');
  assert.strictEqual(mapa.novos, 0, 'nenhum cupom novo aceito nesta rodada');
  assert.strictEqual(limparToasts(), undefined);
  assert.strictEqual(toastsLidos().length, 0, 'os avisos antigos são limpos entre um código e outro');
  assert.strictEqual(mapa.fechados, 4, 'BETA2ON (já resolvido) + VALOR + BETA3K + LIMITE');

  // a regra do pedido: o que o jogo já respondeu NÃO volta para a fila. Chegou prêmio = usou
  // agora; "já usado"/"inválido"/"esgotado" = já tinha usado ou não serve. Nada é digitado de novo.
  digitados.length = 0;
  const mapaRepetido = await resgatarCupons(['BETA2ON', 'VALOR', 'BETA3K', 'LIMITE'], mapa.cupons);
  assert.deepStrictEqual(digitados, [], 'cupom já respondido pelo jogo não é tentado de novo');
  assert.strictEqual(mapaRepetido.tentados, 0);
  assert.strictEqual(mapaRepetido.novos, 0);
  assert.strictEqual(mapaRepetido.fechados, 4);
  assert.strictEqual(mapaRepetido.cupons.VALOR.r, 'ja-usado', 'o resultado antigo continua guardado');
  assert.ok(/já usou/.test(mapaRepetido.cupons.VALOR.msg), 'a mensagem do jogo fica registrada');

  // quando o jogo manda esperar ("muitos códigos errados"), a lista para ali em vez de
  // queimar os cupons restantes (o castigo cresce a cada tentativa)
  digitados.length = 0;
  const mapaBloqueio = await resgatarCupons(['ESPERA', 'BEMVINDOVLAD'], {});
  assert.deepStrictEqual(digitados, ['ESPERA'], 'parou no bloqueio, sem digitar o próximo');
  assert.strictEqual(mapaBloqueio.cupons.ESPERA.r, 'bloqueado');
  assert.ok(!mapaBloqueio.cupons.BEMVINDOVLAD, 'o cupom seguinte fica pendente para a próxima rodada');
  assert.strictEqual(mapaBloqueio.novos, 0);

  // rodada com cupom novo: registra ok e conta os novos
  const mapa2 = await resgatarCupons(['BEMVINDOVLAD'], {});
  assert.strictEqual(mapa2.cupons.BEMVINDOVLAD.r, 'ok');
  assert.strictEqual(mapa2.novos, 1);
  assert.strictEqual(mapa2.fechados, 1);
  console.log('cupons por conta:', JSON.stringify(mapa.cupons));
  console.log('OK: cupons resgatados pela tela do Correio (aviso do jogo classificado), curtos ignorados e os já resgatados pulados');
})();


// ---- leitura direta do save do jogo (sem API em window) --------------------
// localStorage['valor-idle-save-v1:<uid>'] com heroes[].b (6 atributos base)
// e items[] (nome, slot, raridade, bônus). O potencial é a fórmula do jogo.
const SALVOS = {
  'valor-idle-save-v1:UID_TESTE': JSON.stringify({
    savedAt: 1_700_000_000_000,
    heroCap: 200,
    invCap: 250,
    created: 1_699_000_000_000,
    heroes: [
      { id: 1, a: 7, r: 6, lv: 60, b: [90, 100, 80, 40, 70, 20], eq: { arma: 41 } },     // Thorum, tanque
      { id: 2, a: 13, r: 5, lv: 30, b: [100, 30, 70, 30, 100, 10], eq: {} },            // Naja, dps
      { id: 3, a: 0, r: 4, lv: 10, b: [50, 50, 50, 50, 50, 50], eq: {} },               // lendário: não entra como mítico
    ],
    items: [
      { id: 41, s: 'arma', r: 6, nm: 'Espada e Escudo', rf: 7, st: { atk: 412, def: 318 }, eq: 1 },
      { id: 42, s: 'mouse', r: 5, nm: 'Gibão de Couro', st: { crit: 22 }, eq: 0 },
      { id: 43, s: 'mousepad', r: 4, nm: 'Pano Comum', st: { ms: 5 }, eq: 0 },
    ],
    party: [1, 2],
    stats: { opened: 33, crits: 4, kills: 900, bosses: 12, play: 7200 },
    nick: 'ShadowWolf',
  }),
  'rkAt_UID_TESTE': 'token-do-servidor',
};
global.localStorage = {
  get length() { return Object.keys(SALVOS).length; },
  key: (i) => Object.keys(SALVOS)[i] || null,
  getItem: (k) => (k in SALVOS ? SALVOS[k] : null),
  setItem: () => {},
};

const sessao = sessaoDaAba();
assert.strictEqual(sessao.uid, 'UID_TESTE');
assert.strictEqual(sessao.token, true, 'reconhece o token do servidor');

const fichaDoSave = auditarDoSave();
assert.strictEqual(fichaDoSave.uid, 'UID_TESTE');
assert.strictEqual(fichaDoSave.fonte, 'save do jogo');
assert.strictEqual(fichaDoSave.heroisTotal, 3);
assert.strictEqual(fichaDoSave.itensInventario, 3);
assert.deepStrictEqual(fichaDoSave.capacidades, { herois: 200, itens: 250 });
assert.strictEqual(fichaDoSave.equipe.length, 2);
assert.strictEqual(fichaDoSave.contagens.supremos.herois, 1);
assert.strictEqual(fichaDoSave.contagens.miticos.herois, 1);
assert.deepStrictEqual(fichaDoSave.herois.map((h) => h.r).sort(), [5, 6], 'só heróis míticos e supremos são coletados (o lendário fica de fora)');
assert.strictEqual(fichaDoSave.contagens.supremos.itens, 1);
assert.strictEqual(fichaDoSave.contagens.miticos.itens, 1);
assert.strictEqual(fichaDoSave.contagens.supremos.total, 2);

const thorum = fichaDoSave.herois.find((h) => h.nome === 'Thorum');
assert.strictEqual(thorum.papel, 'tank');
assert.strictEqual(thorum.raridade, 'Supremo');
assert.strictEqual(thorum.nivel, 60);
assert.strictEqual(thorum.atributos.def.valor, 100, 'lê os 6 atributos base do save');
assert.strictEqual(thorum.atributos.atk.valor, 90);
assert.strictEqual(thorum.atributos.def.curto, 'DEF');
assert.strictEqual(thorum.atributos.def.principal, true, 'principal do tanque é defesa');
assert.deepStrictEqual(thorum.equipados, ['Espada e Escudo'], 'lista os itens míticos equipados');
// potencial = 100 × Σ peso × min(1, base/cap) / Σ peso  (pesos de tanque, cap 100 no supremo)
const pesosTank = { atk: 0.6, def: 2.2, as: 0.8, ms: 0.4, crit: 0.5, sup: 0.4 };
const somaPesos = Object.values(pesosTank).reduce((a, b) => a + b, 0);
const esperado = Math.round((100 * (0.6 * 0.9 + 2.2 * 1 + 0.8 * 0.8 + 0.4 * 0.4 + 0.5 * 0.7 + 0.4 * 0.2)) / somaPesos);
assert.strictEqual(thorum.potencial, esperado, 'potencial pela fórmula do jogo');
assert.strictEqual(thorum.potencialFaixa, 'Excelente');

const naja = fichaDoSave.herois.find((h) => h.nome === 'Naja');
assert.strictEqual(naja.atributos.atk.principal, true, 'principal do dps é ataque');
assert.strictEqual(naja.raridade, 'Mítico');

const espada = fichaDoSave.itens.find((i) => i.nome === 'Espada e Escudo');
assert.strictEqual(espada.r, 6);
assert.strictEqual(espada.refino, 7, 'guardou o refino que veio no save');
assert.strictEqual(espada.slot, 'arma');
assert.deepStrictEqual(espada.linhas.map((l) => l.texto), ['+412 Ataque', '+318 Defesa']);
assert.strictEqual(espada.equipadoEm, 'Thorum · arma', 'descobre em quem o item está');
const pano = fichaDoSave.itens.find((i) => i.nome === 'Pano Comum');
assert.strictEqual(pano, undefined, 'lendário não entra na lista de míticos/supremos');
assert.strictEqual(fichaDoSave.baús.abertos, 33);
assert.strictEqual(fichaDoSave.nome, 'ShadowWolf');
console.log('save lido:', JSON.stringify({ uid: fichaDoSave.uid, herois: fichaDoSave.heroisTotal, itens: fichaDoSave.itensInventario, supremos: fichaDoSave.contagens.supremos.total, thorum: [thorum.potencial, thorum.potencialFaixa, thorum.equipados] }));

// ---- itens de Capacete/Acessório e status do herói, pelas regras do próprio jogo ----------------
// O Capacete guarda efeitos em `md` e o Acessório em `idl` (não em `st`): sem as funções do jogo
// (expostas pelo hook) essas linhas saíam vazias. Com elas, vem o texto que o jogo mostra.
const SALVOS_JOGO = {
  'valor-idle-save-v1:UID_JOGO': JSON.stringify({
    savedAt: 1_700_000_000_000,
    heroes: [{ id: 1, a: 7, r: 6, lv: 60, b: [90, 100, 80, 40, 70, 20], eq: { habilidade: 51, idolo: 52 } }],
    items: [
      { id: 51, s: 'habilidade', r: 6, nm: 'capuz_x', rf: 3, md: { abilPow: 0.6 } },
      { id: 52, s: 'idolo', r: 5, nm: 'anel_y', idl: [{ k: 'healPow', v: 0.4 }] },
    ],
  }),
  'rkAt_UID_JOGO': 'tok',
};
global.localStorage = {
  get length() { return Object.keys(SALVOS_JOGO).length; },
  key: (i) => Object.keys(SALVOS_JOGO)[i] || null,
  getItem: (k) => (k in SALVOS_JOGO ? SALVOS_JOGO[k] : null),
  setItem: () => {},
};
global.window.__VI = {
  itemLines: (e) => (e.md ? ['+60% Poder das habilidades'] : ['Suas curas curam +40%']),
  itemNm: (e) => (e.nm === 'capuz_x' ? 'Capuz Sombrio' : 'Anel de Safira') + (e.rf ? ' +' + e.rf : ''),
  rfLv: (e) => e.rf || 0,
  setKeyOf: () => '',
  SETS: {},
  SLOT_NAME: { habilidade: 'Capacete', idolo: 'Acessório' },
  heroPot: () => 77,
  heroCalc: () => ({ power: 12345.6, raw: { atk: 190, def: 400, as: 80, ms: 40, crit: 70, sup: 20 } }),
  S: () => ({ heroes: [], items: [] }),
};
const comRegras = auditarDoSave('UID_JOGO');
const capuz = comRegras.itens.find((i) => i.slot === 'habilidade');
assert.strictEqual(capuz.nome, 'Capuz Sombrio +3', 'nome de exibição do jogo, com o refino');
assert.strictEqual(capuz.slotNome, 'Capacete', 'slot com o nome que o jogo mostra');
assert.deepStrictEqual(capuz.linhas.map((l) => l.texto), ['+60% Poder das habilidades'], 'efeito do Capacete (md) lido');
assert.strictEqual(capuz.linhas[0].valor, '+60%');
assert.strictEqual(capuz.refino, 3);
assert.strictEqual(capuz.linhasIncompletas, false);
assert.strictEqual(capuz.equipadoEm, 'Thorum · Capacete');
const anel = comRegras.itens.find((i) => i.slot === 'idolo');
assert.deepStrictEqual(anel.linhas.map((l) => l.texto), ['Suas curas curam +40%'], 'efeito do Acessório (idl) lido');
const heroiJogo = comRegras.herois[0];
assert.strictEqual(heroiJogo.potencial, 77, 'potencial vem da função do jogo');
assert.strictEqual(heroiJogo.poderNumero, 12346);
assert.strictEqual(heroiJogo.atributos.def.valor, 100, 'valor = atributo base');
assert.strictEqual(heroiJogo.atributos.def.total, 400, 'total = o que o jogo mostra com itens');
assert.strictEqual(heroiJogo.atributos.def.itens, 300, 'bônus dos itens = total - base');
assert.strictEqual(heroiJogo.atributos.atk.itens, 100);

// sem as funções do jogo: lê o que dá (st) e AVISA que os efeitos de habilidade/ídolo não foram lidos
global.window.__VI = null;
const semRegras = auditarDoSave('UID_JOGO');
const capuzSem = semRegras.itens.find((i) => i.slot === 'habilidade');
assert.strictEqual(capuzSem.linhasIncompletas, true, 'não finge que leu o efeito');
assert.strictEqual(semRegras.herois[0].atributos.def.itens, null, 'sem cálculo do jogo não inventa bônus');
console.log('OK: itens de Capacete/Acessório, nome com refino, slot e bônus dos atributos vêm das regras do jogo; sem elas avisa "incompleto"');

assert.strictEqual(sessaoDaAba('UID_NAO_EXISTE'), null, 'a aba não confirma o UID de outro save');
assert.strictEqual(auditarDoSave('UID_NAO_EXISTE'), null, 'um UID ausente nunca devolve o save de outra conta');

// save de prévia local (uid "local") não é conta de verdade: nunca vale como sessão nem ficha
const SALVO_LOCAL = { 'valor-idle-save-v1:local': JSON.stringify({ savedAt: 1_800_000_000_000, heroes: [], items: [] }) };
global.localStorage = {
  get length() { return Object.keys(SALVO_LOCAL).length; },
  key: (i) => Object.keys(SALVO_LOCAL)[i] || null,
  getItem: (k) => (k in SALVO_LOCAL ? SALVO_LOCAL[k] : null),
  setItem: () => {},
};
assert.deepStrictEqual(lerSaves(), [], 'lerSaves ignora o save da prévia local');
assert.strictEqual(sessaoDaAba(), null, 'prévia local não finge sessão');
assert.strictEqual(sessaoDaAba('local'), null, 'nem pedindo o uid "local"');
assert.strictEqual(auditarDoSave(), null, 'prévia local não gera ficha');
global.window.__VI = { ACCT: () => ({ mode: 'local', user: { uid: 'local', provider: 'local', email: '' } }) };
assert.strictEqual(emPreviaLocal(), true, 'reconhece o modo prévia local');
global.window.__VI = { ACCT: () => ({ mode: 'firebase', user: { uid: 'u1', provider: 'password' } }) };
assert.strictEqual(emPreviaLocal(), false, 'conta real não é prévia');
global.window.__VI = null;
console.log('OK: save/prévia local (uid "local") é ignorado como sessão e como conta');

// aba sem save nenhum: o auditor avisa em vez de inventar
global.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {} };
assert.strictEqual(sessaoDaAba(), null, 'sem save não existe sessão');
assert.strictEqual(auditarDoSave(), null, 'sem save não existe ficha');
console.log('OK: auditoria lida do save do jogo (heróis, 6 atributos, potencial, itens, contagens) sem depender de window.__VI');

// ---- a parede "LIMITE DE CONTAS NESTA REDE" --------------------------------
// a 5ª conta da mesma rede não carrega: o jogo mostra o aviso (e o enganoso
// "Não deu para carregar seu progresso agora"), sem save nem nada na tela.
(async () => {
  const aviso = documento.createElement('div');
  aviso.textContent = 'BEM-VINDO DE VOLTA raio_fenix raio.fenix.emtuqmgr@buslink24.com ' +
    'Não deu para carregar seu progresso agora. Confira a internet e toque em Entrar de novo. JOGAR ' +
    'Não é você? Trocar de conta LIMITE DE CONTAS NESTA REDE ' +
    'Esta rede já tem 4 contas do VALOR IDLE. Para evitar contas múltiplas (e trocas de itens entre elas), ' +
    'esta conta não carrega nesta rede.';
  documento.body.appendChild(aviso);

  const travada = limiteDeRede();
  console.log('parede de rede:', travada);
  assert.ok(/^limite de rede: LIMITE DE CONTAS NESTA REDE/.test(travada), 'reconhece o aviso do jogo: ' + travada);
  assert.ok(/já tem 4 contas/.test(travada), 'guarda o motivo que o jogo escreveu');
  assert.ok(/Não deu para carregar seu progresso/.test(travada), 'guarda também a resposta confusa do login');

  // a coleta nem tenta mexer na conta travada
  const coleta = await cuidarDaConta({ cupons: ['BETA3K'] });
  assert.strictEqual(coleta.limiteRede, true, 'marca que foi limite de rede');
  assert.strictEqual(coleta.fase, 'limite de rede');
  assert.ok(/limite de rede/.test(coleta.erro || ''), 'o motivo sai no erro: ' + coleta.erro);
  assert.strictEqual(coleta.correio.pegas, 0, 'não mexe no correio');
  assert.strictEqual(coleta.baus.abertos, 0, 'não mexe nos baús');

  // sem a parede, o caminho normal continua valendo
  aviso.textContent = 'HERÓIS INVENTÁRIO BAÚS MASMORRAS FORJA PVP MERCADO LOJA';
  assert.strictEqual(limiteDeRede(), '', 'tela normal não é limite de rede');
  console.log('OK: bloqueio \"LIMITE DE CONTAS NESTA REDE\" reconhecido (nem tenta usar a conta)');
})();
