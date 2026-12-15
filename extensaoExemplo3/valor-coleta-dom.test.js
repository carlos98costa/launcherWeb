const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup({ letters = ['a'], vip = true, chestCount = 2, stuck = false, offline = false } = {}) {
  let page = 'game', clicks = [], remaining = [...letters], count = chestCount;
  const button = (fn, extra = {}) => Object.assign({ disabled: false, getAttribute: () => null, click: fn }, extra);
  const doc = {
    getElementById: () => null,
    querySelectorAll(sel) {
      return sel === '[data-act="postGet"][data-id]' && page === 'mail'
        ? remaining.map(id => ({ getAttribute: () => id })) : [];
    },
    querySelector(sel) {
      if (sel === '#postBtn, [data-act="postOpen"]') return button(() => { clicks.push('postOpen'); page = 'mail'; });
      if (sel === '.pst-list') return page === 'mail' ? { textContent: offline ? 'O Correio ainda não está ligado no servidor.' : '' } : null;
      if (sel === '.pst-list .pst-empty') return page === 'mail' && (!remaining.length || offline) ? { textContent: offline ? 'O Correio ainda não está ligado no servidor.' : 'Nenhuma carta por enquanto.' } : null;
      if (sel === '.pst-list .pst-m') return page === 'mail' && remaining.length ? {} : null;
      if (sel === '[data-act="postGet"][data-id]') return page === 'mail' && remaining.length ? button(() => { clicks.push('postGet'); if (!stuck) remaining.shift(); }, { getAttribute: () => remaining[0] }) : null;
      if (sel === '#modalBox [data-act="closeModal"]') return page === 'mail' ? button(() => { clicks.push('close'); page = 'game'; }) : null;
      if (sel === '[data-act="tab"][data-tab="baus"]') return button(() => { clicks.push('baus'); page = 'chests'; });
      if (sel === '[data-act="openAllVip"]') return page === 'chests' ? button(() => { clicks.push('vip'); if (!stuck) count = 0; }, { disabled: count === 0, classList: { contains: c => c === (vip ? 'on' : 'lock') } }) : null;
      return null;
    }
  };
  const win = { __viForcarHost: true };
  const context = { window: win, document: doc, location: { hostname: 'localhost' }, localStorage: { getItem: () => null, setItem() {} }, console, Date, Promise, setTimeout(fn, ms) { if (ms === 1000) return 0; return setTimeout(fn, 0); } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/valor-auditor.user.js', 'utf8'), context);
  return { api: win.__viAuditor, clicks };
}

test('coleta explícita usa controles DOM e abertura VIP', async () => {
  const { api, clicks } = setup();
  assert.equal(typeof api.coletarCorreioEAbrirBaus, 'function');
  const r = await api.coletarCorreioEAbrirBaus();
  assert.equal(r.erro, undefined);
  assert.equal(r.cartasConfirmadas, 1);
  assert.deepEqual(clicks, ['postOpen', 'postGet', 'close', 'baus', 'vip']);
});

test('sem VIP para antes de abrir baús', async () => {
  const { api, clicks } = setup({ letters: [], vip: false });
  const r = await api.coletarCorreioEAbrirBaus();
  assert.match(r.erro, /requer VIP/);
  assert.equal(clicks.includes('vip'), false);
});

test('correio indisponível interrompe antes dos baús', async () => {
  const { api, clicks } = setup({ offline: true });
  const r = await api.coletarCorreioEAbrirBaus();
  assert.match(r.erro, /correio indisponível/);
  assert.deepEqual(clicks, ['postOpen']);
});

test('sem confirmação da carta interrompe sem repetir clique', async () => {
  const { api, clicks } = setup({ stuck: true });
  const r = await api.coletarCorreioEAbrirBaus();
  assert.match(r.erro, /não confirmada/);
  assert.equal(r.cartasConfirmadas, 0);
  assert.deepEqual(clicks, ['postOpen', 'postGet']);
});

test('sem confirmação VIP informa resultado incerto sem repetir', async () => {
  const { api, clicks } = setup({ letters: [], stuck: true });
  const r = await api.coletarCorreioEAbrirBaus();
  assert.match(r.erro, /baús não confirmada/);
  assert.equal(r.baus, 'tentativa não confirmada');
  assert.equal(clicks.filter(x => x === 'vip').length, 1);
});

test('limite de cartas interrompe operação parcial', async () => {
  const { api, clicks } = setup({ letters: Array.from({ length: 51 }, (_, i) => String(i)) });
  const r = await api.coletarCorreioEAbrirBaus();
  assert.match(r.erro, /limite de 50 cartas/);
  assert.equal(r.cartasConfirmadas, 50);
  assert.equal(clicks.includes('baus'), false);
});

test('concorrência é recusada', async () => {
  const { api, clicks } = setup();
  const primeira = api.coletarCorreioEAbrirBaus();
  const segunda = await api.coletarCorreioEAbrirBaus();
  assert.match(segunda.erro, /já em andamento/);
  await primeira;
  assert.equal(clicks.filter(x => x === 'postOpen').length, 1);
});

test('baús vazios não acionam VIP', async () => {
  const { api, clicks } = setup({ letters: [], chestCount: 0 });
  const r = await api.coletarCorreioEAbrirBaus();
  assert.equal(r.baus, 'nenhum disponível');
  assert.equal(clicks.includes('vip'), false);
});
