/**
 * Testes do login injetado pelo painel de auditoria (auditoria.js).
 *
 * Bug que este teste existe para travar: o `scriptLogin` era injetado no dom-ready e
 * enviava o formulário da landing S1 enquanto o jogo ainda estava em `busy` e
 * `ACCT.mode === "local"`. O submit caía em `acctEmailIn`, que vira `acctPreview()`:
 * criava uma conta de prévia local (uid "local") e nunca logava na conta de verdade.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FONTE = fs.readFileSync(path.join(__dirname, 'auditoria.js'), 'utf8');
const INICIO = FONTE.indexOf('  function injetarLogin(pane) {');
const FIM = FONTE.indexOf('  /* -------------------- entrada/saída de dados', INICIO);
assert.ok(INICIO >= 0 && FIM > INICIO, 'extraiu injetarLogin/scriptLogin do auditoria.js');
const { injetarLogin, scriptLogin } = new Function(
  FONTE.slice(INICIO, FIM) + '\n  return { injetarLogin, scriptLogin };',
)();

function montarPagina(opcoes = {}) {
  const tituloClasses = new Set(opcoes.tituloClasses || ['busy']);
  const acct = Object.assign({ mode: 'local', ready: true, user: null }, opcoes.acct || {});
  const logs = [];
  const estado = { envios: 0, switches: 0, email: '', pw: '', iniciou: 0 };
  const no = (extra = {}) => Object.assign({
    offsetParent: null,
    disabled: false,
    value: '',
    focado: false,
    eventos: [],
    focus() { this.focado = true; },
    dispatchEvent(ev) { this.eventos.push(ev && ev.type); },
    getClientRects() { return [{}]; },
  }, extra);
  const emailIn = no();
  const pwIn = no();
  const botao = no({
    click() {
      estado.envios += 1;
      estado.email = emailIn.value;
      estado.pw = pwIn.value;
    },
  });
  const form = Object.assign(no(), {
    querySelector(sel) {
      if (sel === 'input[name="email"]') return emailIn;
      if (sel === 'input[name="pw"]') return pwIn;
      if (sel === 'button[type="submit"]') return botao;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'input') return [emailIn, pwIn];
      return [];
    },
    dispatchEvent(ev) {
      if (ev && ev.type === 'submit') estado.envios += 1;
      return true;
    },
  });
  const botaoTrocar = no({ click() { estado.switches += 1; } });
  const title = { classList: { contains: (c) => tituloClasses.has(c) } };
  const document = {
    querySelector(sel) {
      if (sel === '[data-ti="switch"]') return opcoes.semTrocar ? null : botaoTrocar;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'form[data-f="login"]') return opcoes.semForm ? [] : [form];
      return [];
    },
    getElementById(id) {
      return id === 'title' ? title : null;
    },
  };
  let relogio = 0;
  let sequencia = 1;
  const timers = [];
  const sandbox = {
    document,
    console: { log: (...a) => logs.push(a.join(' ')), warn() {}, error() {} },
    Date: { now: () => relogio },
    setTimeout(fn, ms) {
      const id = sequencia++;
      timers.push({ id, fn, em: relogio + (Number(ms) || 0) });
      return id;
    },
    Event: class Event { constructor(type) { this.type = type; } },
    KeyboardEvent: class KeyboardEvent { constructor(type) { this.type = type; } },
  };
  sandbox.window = sandbox;
  sandbox.__VI = { ACCT: () => acct };
  const contexto = vm.createContext(sandbox);
  const avancar = (ms) => {
    const alvo = relogio + ms;
    for (;;) {
      timers.sort((a, b) => a.em - b.em || a.id - b.id);
      const proximo = timers[0];
      if (!proximo || proximo.em > alvo) break;
      timers.shift();
      relogio = proximo.em;
      proximo.fn();
    }
    relogio = alvo;
  };
  const rodarLogin = (email, pw) => {
    estado.iniciou += 1;
    vm.runInContext(scriptLogin(email, pw), contexto);
    return sandbox;
  };
  return { estado, acct, tituloClasses, logs, document, form, emailIn, pwIn, sandbox, avancar, rodarLogin };
}

test('scriptLogin espera o Firebase sair do modo local/busy e só então envia o login', () => {
  const p = montarPagina({ acct: { mode: 'local', user: null }, tituloClasses: ['busy'] });
  p.rodarLogin('conta@buslink24.com', 'senha123');

  // jogo ainda carregando em modo local: o formulário da landing existe, mas NÃO pode ser enviado
  p.avancar(10000);
  assert.equal(p.estado.envios, 0, 'não enviou o login enquanto o jogo estava em prévia local/busy');
  assert.equal(p.emailIn.value, 'conta@buslink24.com');
  assert.equal(p.pwIn.value, 'senha123');

  // Firebase pronto, porém a tela ainda está ocupada
  p.acct.mode = 'firebase';
  p.avancar(5000);
  assert.equal(p.estado.envios, 0, 'ainda não enviou com #title.busy');

  // tela liberada: agora sim preenche e clica em entrar
  p.tituloClasses.delete('busy');
  p.avancar(1000);
  assert.equal(p.estado.envios, 1, 'enviou o login uma vez quando ficou pronto');
  assert.equal(p.estado.email, 'conta@buslink24.com');
  assert.equal(p.estado.pw, 'senha123');
  assert.ok(p.emailIn.eventos.includes('input') && p.emailIn.eventos.includes('change'));
  assert.ok(p.logs.some((l) => /login enviado para conta@buslink24\.com/.test(l)));
});

test('scriptLogin troca de conta em vez de enviar o formulário por cima de outra logada', () => {
  const p = montarPagina({
    tituloClasses: [],
    acct: { mode: 'firebase', ready: true, user: { uid: 'u2', email: 'outra@buslink24.com', provider: 'password' } },
  });
  p.rodarLogin('minha@buslink24.com', 'senha123');
  p.avancar(1000);
  assert.equal(p.estado.envios, 0, 'não envia login enquanto há outra conta na tela');
  assert.ok(p.estado.switches >= 1, 'clicou em "Trocar de conta"');

  // depois que a outra conta saiu, aparece o formulário e o login é enviado
  p.acct.user = null;
  p.avancar(2000);
  assert.equal(p.estado.envios, 1);
  assert.equal(p.estado.email, 'minha@buslink24.com');
});

test('scriptLogin desiste quando o jogo fica offline e não fica preso a uma injeção antiga', () => {
  const off = montarPagina({ tituloClasses: [], acct: { mode: 'offline', ready: true, user: null, err: 'sem internet' } });
  off.rodarLogin('conta@buslink24.com', 'senha123');
  off.avancar(5000);
  assert.equal(off.estado.envios, 0);
  assert.ok(off.logs.some((l) => /desisti: o jogo ficou offline/.test(l)));

  // uma injeção nova (ex.: usuário corrigiu a senha) cancela a anterior
  const p = montarPagina({ tituloClasses: [], acct: { mode: 'local', user: null } });
  p.rodarLogin('antiga@buslink24.com', 'senhaVelha');
  p.rodarLogin('nova@buslink24.com', 'senhaNova');
  p.acct.mode = 'firebase';
  p.avancar(2000);
  assert.equal(p.estado.envios, 1, 'só a injeção mais nova enviou o login');
  assert.equal(p.estado.email, 'nova@buslink24.com');
  assert.equal(p.estado.pw, 'senhaNova');
});

test('injetarLogin não consome o login pendente em about:blank e injeta na página do jogo', () => {
  let url = 'about:blank';
  const chamadas = [];
  const pane = {
    _pendingLogin: { email: 'conta@buslink24.com', pw: 'senha123' },
    _webview: {
      src: 'about:blank',
      getURL: () => url,
      executeJavaScript: async (codigo) => { chamadas.push(codigo); return true; },
    },
  };
  injetarLogin(pane);
  assert.equal(chamadas.length, 0, 'não injetou no about:blank');
  assert.deepEqual(pane._pendingLogin, { email: 'conta@buslink24.com', pw: 'senha123' }, 'manteve o login pendente');

  url = 'https://valoridle.com.br/';
  pane._webview.src = url;
  injetarLogin(pane);
  assert.equal(chamadas.length, 1, 'injetou na página do jogo');
  assert.ok(chamadas[0].includes('const ALVO = "conta@buslink24.com"'));
  assert.equal(pane._pendingLogin, null, 'consumiu o pendente depois de injetar');
});

/**
 * Página com a landing S1 (form de login + botão JOGAR) e o jogo entrando com
 * `#modalBox.m-nick` / `form#nickF`. O teste controla o que acontece ao clicar em JOGAR
 * (`aoEntrar`) e ao enviar cada nick (`aoNick`).
 */
function montarPaginaNick(opcoes = {}) {
  const estado = {
    envios: 0,
    cliquesEntrar: 0,
    nicksTentados: [],
    nickConfirmado: '',
    modalNick: false,
    s: null,
    sessao: false,
    s1Msg: '',
  };
  const acct = { mode: 'firebase', ready: true, user: null };
  const logs = [];
  const no = (extra = {}) => Object.assign({
    offsetParent: null,
    disabled: false,
    value: '',
    focado: false,
    eventos: [],
    focus() { this.focado = true; },
    dispatchEvent(ev) { this.eventos.push(ev && ev.type); },
    getClientRects() { return [{}]; },
  }, extra);
  const emailIn = no();
  const pwIn = no();
  let botaoLogin;
  const formLogin = Object.assign(no(), {
    querySelector(sel) {
      if (sel === 'input[name="email"]') return emailIn;
      if (sel === 'input[name="pw"]') return pwIn;
      if (sel === 'button[type="submit"]') return botaoLogin;
      return null;
    },
    querySelectorAll(sel) { return sel === 'input' ? [emailIn, pwIn] : []; },
    dispatchEvent(ev) { if (ev && ev.type === 'submit') estado.envios += 1; return true; },
  });
  botaoLogin = no({
    click() {
      estado.envios += 1;
      const email = emailIn.value;
      const user = { uid: 'u1', email, provider: 'password', fresh: true };
      acct.user = user;
      if (opcoes.loginOk) opcoes.loginOk(user, estado);
    },
  });
  const botaoEntrar = no({
    click() {
      estado.cliquesEntrar += 1;
      if (opcoes.aoEntrar) opcoes.aoEntrar(estado, page);
    },
  });
  const inputNick = no();
  const errNick = no({ textContent: '' });
  let botaoNick;
  const formNick = Object.assign(no(), {
    querySelector(sel) {
      if (sel === 'input[name="nick"]') return inputNick;
      if (sel === 'button[type="submit"], button') return botaoNick;
      return null;
    },
  });
  botaoNick = no({
    click() {
      const nick = inputNick.value;
      estado.nicksTentados.push(nick);
      if (opcoes.aoNick) return opcoes.aoNick(nick, estado, page);
      estado.nickConfirmado = nick;
      if (estado.s) estado.s.prof.nick = nick;
      estado.modalNick = false;
    },
  });
  const title = { classList: { contains: () => false } };
  const modal = { classList: { contains: (c) => c === 'hidden' && !estado.modalNick } };
  const modalBox = {
    className: 'modal-box m-nick',
    querySelector: (sel) => (estado.modalNick && /form|nickF/.test(sel) ? formNick : null),
  };
  const document = {
    querySelector(sel) {
      if (sel === '[data-ti="switch"]') return null;
      if (sel === '#title .s1c-msg') return estado.s1Msg ? no({ textContent: estado.s1Msg }) : null;
      if (sel.indexOf('#title [data-ti="enter"]') >= 0 || sel === '#title .s1c-go' || sel === '#title [data-ti="play"]') return botaoEntrar;
      if (sel.indexOf('#modalBox.m-nick') >= 0) return estado.modalNick ? (sel === '#modalBox.m-nick' ? modalBox : formNick) : null;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'form[data-f="login"]') return acct.user ? [] : [formLogin];
      return [];
    },
    getElementById(id) {
      if (id === 'title') return title;
      if (id === 'modal') return modal;
      if (id === 'modalBox') return estado.modalNick ? modalBox : null;
      if (id === 'nickF') return estado.modalNick ? formNick : null;
      if (id === 'nickErr') return errNick;
      return null;
    },
  };
  let relogio = 0;
  let sequencia = 1;
  const timers = [];
  const sandbox = {
    document,
    console: { log: (...a) => logs.push(a.join(' ')), warn() {}, error() {} },
    Date: { now: () => relogio },
    setTimeout(fn, ms) {
      const id = sequencia++;
      timers.push({ id, fn, em: relogio + (Number(ms) || 0) });
      return id;
    },
    clearTimeout() {},
    Event: class Event { constructor(type) { this.type = type; } },
    KeyboardEvent: class KeyboardEvent { constructor(type) { this.type = type; } },
  };
  sandbox.window = sandbox;
  sandbox.__VI = {
    ACCT: () => acct,
    S: () => estado.s,
    nickNewCheck: opcoes.nickNewCheck,
    nickSuggest: opcoes.nickSuggest,
  };
  const contexto = vm.createContext(sandbox);
  const avancar = (ms) => {
    const alvo = relogio + ms;
    for (;;) {
      timers.sort((a, b) => a.em - b.em || a.id - b.id);
      const proximo = timers[0];
      if (!proximo || proximo.em > alvo) break;
      timers.shift();
      relogio = proximo.em;
      proximo.fn();
    }
    relogio = alvo;
  };
  const page = { estado, acct, logs, sandbox, avancar, formNick, inputNick, errNick, botaoNick };
  page.rodarLogin = (email, pw) => {
    vm.runInContext(scriptLogin(email, pw), contexto);
    return sandbox;
  };
  return page;
}

test('scriptLogin entra no jogo pelo JOGAR e sai do modal de nick enviando um nick válido', () => {
  const p = montarPaginaNick({
    nickSuggest: () => 'ab', // sugestão inválida: o script precisa gerar um nick válido
    aoEntrar(estado, page) {
      estado.s = { prof: { nick: '' } };
      estado.modalNick = true;
      page.inputNick.value = 'ab';
    },
    aoNick(nick, estado, page) {
      if (nick === 'ab') { page.errNick.textContent = 'Nick inválido.'; return; }
      estado.nickConfirmado = nick;
      estado.s.prof.nick = nick;
      estado.modalNick = false;
    },
  });
  p.rodarLogin('conta@buslink24.com', 'senha123');
  p.avancar(20000);
  assert.ok(p.estado.cliquesEntrar >= 1, 'clicou em JOGAR na S1 depois do login');
  assert.equal(p.estado.modalNick, false, 'saiu do modal de nick');
  assert.match(p.estado.nickConfirmado, /^[A-Za-z0-9_]{3,16}$/, 'confirmou um nick válido');
  assert.notEqual(p.estado.nickConfirmado, 'ab');
  assert.ok(p.logs.some((l) => /entrando no jogo/.test(l)));
  assert.ok(p.logs.some((l) => /nick resolvido/.test(l)));
  assert.ok(!p.logs.some((l) => /desisti/.test(l)));
});

test('scriptLogin reconhece a conta que já tem nick no servidor e não abre/submete o modal', () => {
  const p = montarPaginaNick({
    aoEntrar(estado) {
      estado.s = { prof: { nick: 'V3sfn5vq' } };
      estado.modalNick = false;
    },
  });
  p.rodarLogin('conta@buslink24.com', 'senha123');
  p.avancar(10000);
  assert.ok(p.estado.cliquesEntrar >= 1);
  assert.deepEqual(p.estado.nicksTentados, [], 'não enviou nick nenhum');
  assert.ok(p.logs.some((l) => /nick resolvido: V3sfn5vq/.test(l)));
});

test('scriptLogin tenta outro nick quando o jogo recusa o primeiro (em uso / permissão)', () => {
  const p = montarPaginaNick({
    nickNewCheck: () => '',
    aoEntrar(estado, page) {
      estado.s = { prof: { nick: '' } };
      estado.modalNick = true;
      page.inputNick.value = 'Jogador';
    },
    aoNick(nick, estado, page) {
      if (estado.nicksTentados.length === 1) {
        page.errNick.textContent = 'Esse nick já está em uso. Tente outro.';
        return;
      }
      page.errNick.textContent = '';
      estado.nickConfirmado = nick;
      estado.s.prof.nick = nick;
      estado.modalNick = false;
    },
  });
  p.rodarLogin('conta@buslink24.com', 'senha123');
  p.avancar(20000);
  assert.ok(p.estado.nicksTentados.length >= 2, 'tentou mais de um nick');
  assert.equal(p.estado.modalNick, false);
  assert.equal(p.estado.s.prof.nick, p.estado.nickConfirmado);
  assert.ok(p.logs.some((l) => /recusado: Esse nick já está em uso/.test(l)));
  assert.ok(p.logs.some((l) => /nick resolvido/.test(l)));
});

test('scriptLogin insiste no JOGAR da S1 quando o progresso falha uma vez e resolve o nick depois', () => {
  const p = montarPaginaNick({
    aoEntrar(estado, page) {
      if (estado.cliquesEntrar === 1) {
        estado.s1Msg = 'Não deu para carregar seu progresso agora. Confira a internet e toque em Entrar de novo.';
        return;
      }
      estado.s1Msg = '';
      estado.s = { prof: { nick: '' } };
      estado.modalNick = true;
      page.inputNick.value = 'Jogador';
    },
  });
  p.rodarLogin('conta@buslink24.com', 'senha123');
  p.avancar(30000);
  assert.equal(p.estado.cliquesEntrar, 2, 'clicou em JOGAR de novo depois do erro transitório');
  assert.equal(p.estado.modalNick, false, 'saiu do modal de nick');
  assert.match(p.estado.nickConfirmado, /^[A-Za-z0-9_]{3,16}$/);
  assert.ok(p.logs.some((l) => /tentando entrar de novo/.test(l)));
  assert.ok(p.logs.some((l) => /nick resolvido/.test(l)));
  assert.ok(!p.logs.some((l) => /desisti/.test(l)));
});

test('scriptLogin desiste com erro claro depois de insistir na S1 sem carregar o progresso', () => {
  const p = montarPaginaNick({
    aoEntrar(estado) {
      estado.s1Msg = 'Não deu para carregar seu progresso agora. Confira a internet e toque em Entrar de novo.';
    },
  });
  p.rodarLogin('conta@buslink24.com', 'senha123');
  p.avancar(60000);
  assert.equal(p.estado.cliquesEntrar, 3, 'tentou 3 vezes no total e parou');
  assert.equal(p.estado.modalNick, false);
  assert.ok(p.logs.some((l) => /desisti: o jogo não entrou/.test(l)), 'registrou erro claro');
  assert.ok(p.logs.some((l) => /Não deu para carregar seu progresso/.test(l)));
});

test('scriptLogin desiste com erro claro quando o jogo recusa todos os nicks', () => {
  const p = montarPaginaNick({
    aoEntrar(estado, page) {
      estado.s = { prof: { nick: '' } };
      estado.modalNick = true;
      page.inputNick.value = 'Jogador';
    },
    aoNick(nick, estado, page) {
      page.errNick.textContent = 'Esse nick não pode ser usado. Tente outro.';
    },
  });
  p.rodarLogin('conta@buslink24.com', 'senha123');
  p.avancar(120000);
  assert.ok(p.estado.nicksTentados.length >= 2, 'tentou mais de um nick');
  assert.equal(p.estado.modalNick, true, 'não fechou o modal fingindo sucesso');
  assert.ok(p.logs.some((l) => /desisti: o jogo recusou os nicks/.test(l)), 'registrou o motivo');
  assert.ok(p.logs.some((l) => /Esse nick não pode ser usado/.test(l)));
});

test('scriptLogin preenche e envia o formulário oficial quando o hook está ausente', () => {
  const p = montarPagina({ tituloClasses: [] });
  delete p.sandbox.__VI;
  p.rodarLogin('conta@buslink24.com', 'senha123');
  p.avancar(3000);
  assert.equal(p.estado.email, 'conta@buslink24.com');
  assert.equal(p.estado.pw, 'senha123');
  assert.equal(p.estado.envios, 1);
});
