'use strict';

/**
 * Teste da página "Buscar itens" (Supremo & Mítico) rodando no Electron de verdade.
 *
 * Sobe a janela do launcher (oculta) com o preload real, semeia a auditoria com as
 * fixtures + uma conta no formato do auditor real (slotNome/conjunto/equipado/st) e
 * dirige a página: abrir/fechar, contadores, busca, filtros (raridade, slot, status,
 * equipado), favoritos persistidos, CSV via diálogo de salvar interceptado, botões
 * Limpar/Exemplo/Voltar e a troca visão↔auditoria.
 *
 *   npx electron itens-painel.test.js
 */

const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarStore } = require('./auditoria-store.js');
const { registrarIpcAuditoria } = require('./auditoria-ipc.js');
const { criarExtensoes } = require('./extensoes.js');

const usuarioData = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-itens-'));
const arquivoCsv = path.join(usuarioData, 'itens-filtrados.csv');

app.setPath('userData', usuarioData);
app.disableHardwareAcceleration();

const { FIXTURES } = require('./auditoria-fixtures.js');

const resultados = [];
function checar(nome, condicao, extra) {
  resultados.push({ nome, ok: !!condicao, extra: condicao ? '' : String(extra === undefined ? 'condição falsa' : extra) });
}

let janela = null;

async function principal() {
  // mesmos handlers do app (o teste não roda o main.js, para não abrir janela nem carregar o jogo)
  registrarIpcAuditoria({ ipcMain, dialog, BrowserWindow, app, dataDir: usuarioData, janelaPrincipal: () => janela });
  ipcMain.handle('config:get', () => JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8')));
  ipcMain.handle('config:set', (_evento, parcial) => {
    const atual = JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8'));
    const proximo = { ...atual, ...(parcial || {}) };
    fs.writeFileSync(path.join(usuarioData, 'config.json'), JSON.stringify(proximo), 'utf8');
    return proximo;
  });
  ipcMain.handle('session:clearAccount', () => true);
  ipcMain.handle('session:clearAll', () => true);
  const extensoes = criarExtensoes({
    lerConfig: () => JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8')),
  });
  ipcMain.handle('extensions:getSampleToolsBundle', () => extensoes.bundle());
  ipcMain.on('extensions:getSampleToolsBundleSync', (evento) => {
    evento.returnValue = extensoes.bundle();
  });
  ipcMain.handle('extensions:invalidateScriptCache', () => extensoes.invalidar());
  ipcMain.handle('extensions:getGuestPreloadUrl', () => extensoes.guestPreloadUrl());
  ipcMain.handle('popout:closeAll', () => true);
  ipcMain.handle('popout:close', () => true);

  // conta extra no formato do auditor real (slotNome, conjunto, equipadoEm, st) —
  //fixture Thiago já traz um Supremo + um Mítico
  const extra = {
    email: 'extra.conta.zk2n@buslink24.com',
    pw: 'senhaExtra',
    nick: 'ExtraConta',
    uid: 'UID_EXTRA',
    atualizadoEm: Date.now(),
    itens: [
      {
        id: 77,
        nome: 'Capuz Sombrio +3',
        r: 6,
        raridade: 'Supremo',
        slot: 'habilidade',
        slotNome: 'Capacete',
        refino: 3,
        conjunto: 'Sombrio',
        equipadoEm: 'Aeron · Capacete',
        bloqueado: true,
        st: { atk: 55, as: 40, crit: 51, def: 20 },
        linhas: [
          { valor: '+55', texto: '+55 Ataque' },
          { valor: '+40', texto: '+40 Vel. de Ataque' },
          { valor: '+51', texto: '+51 Crítico' },
          { valor: '+20', texto: '+20 Defesa' },
        ],
        fonte: 'save do jogo + regras do jogo',
      },
      {
        // Capacete sem números: só efeitos (linhas como o jogo mostra)
        id: 78,
        nome: 'Elmo Sagrado +2',
        r: 5,
        raridade: 'Mítico',
        slot: 'habilidade',
        slotNome: 'Capacete',
        refino: 2,
        conjunto: 'Sagrado',
        equipadoEm: '',
        bloqueado: false,
        st: {},
        linhas: [
          { valor: '+54,5%', texto: '+54,5% Poder das habilidades' },
          { valor: '-22,3%', texto: '-22,3% Recarga das habilidades' },
          { valor: '+4', texto: '+4 Golpes/alvos extras' },
        ],
        fonte: 'save do jogo + regras do jogo',
      },
    ],
  };
  const store = criarStore(usuarioData);
  store.mesclar([...FIXTURES, extra]);

  // evita que as abas da grade tentem abrir o jogo de verdade
  fs.writeFileSync(path.join(usuarioData, 'config.json'), JSON.stringify({ lastUrl: '', accountCount: 1, accountUrls: {}, openAccounts: [1] }), 'utf8');

  dialog.showSaveDialog = async () => ({ canceled: false, filePath: arquivoCsv });

  janela = new BrowserWindow({
    show: false,
    width: 1440,
    height: 900,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false,
    },
  });

  const errosDoRenderer = [];
  janela.webContents.on('console-message', (_evento, nivel, mensagem) => {
    if (/error|Erro|Error/.test(String(mensagem)) || nivel === 3) errosDoRenderer.push(String(mensagem));
  });

  await janela.loadFile(path.join(__dirname, 'index.html'));
  const rodar = (codigo) => janela.webContents.executeJavaScript(codigo, true);
  await rodar('new Promise(r => setTimeout(r, 400))');

  const esperar = async (codigo, nome, tentativas = 20) => {
    let ultimo = null;
    for (let i = 0; i < tentativas; i += 1) {
      ultimo = await rodar(codigo);
      if (ultimo) return ultimo;
      await rodar('new Promise(r => setTimeout(r, 150))');
    }
    checar(nome + ' (tempo)', false, 'nunca ficou verdade: ' + codigo.slice(0, 120));
    return ultimo;
  };

  const qtdLinhas = () => rodar("document.querySelectorAll('#itTb tr').length");
  const nomesLinhas = () => rodar("[...document.querySelectorAll('#itTb .it-nome')].map(n => n.textContent)");
  const limparFiltros = () => rodar("document.getElementById('itBtnLimpar').click()");
  const chipClique = (sel, v) => rodar(`(() => { const c = [...document.querySelectorAll('${sel} .it-chip')].find((x) => x.dataset.v === ${JSON.stringify(v)}); if (!c) return false; c.click(); return true; })()`);
  const stClique = (k) => rodar(`(() => { const c = [...document.querySelectorAll('#itFiltSt .it-chip')].find((x) => x.dataset.k === ${JSON.stringify(k)}); if (!c) return false; c.click(); return true; })()`);

  // ── página existe e começa escondida ──
  checar('página existe no HTML', await rodar("!!document.getElementById('itensView')"));
  checar('página começa escondida', await rodar("document.getElementById('itensView').hidden === true"));
  checar('botão Itens na toolbar', await rodar("!!document.getElementById('btnItens')"));
  checar('começa na grade', await rodar("document.body.dataset.view === 'grid'"));

  // ── abre a página ──
  await rodar("document.getElementById('btnItens').click()");
  await esperar("document.getElementById('itensView').hidden === false", 'página abriu');
  checar('visão itens e grade escondida por CSS', await rodar("document.body.dataset.view === 'itens' && getComputedStyle(document.getElementById('grid')).display === 'none'"));
  checar('botão Itens fica ativo', await rodar("document.getElementById('btnItens').classList.contains('is-active')"));

  await esperar("document.getElementById('itNtot').textContent === '4'", '4 itens carregados da auditoria');
  checar('total = 4 itens', await rodar("document.getElementById('itNtot').textContent === '4'"));
  checar('subtítulo: 2 supremos, 2 míticos', await rodar("/4 item\\(ns\\) lido\\(s\\) em 2 conta\\(s\\) · 2 supremo\\(s\\) · 2 mítico\\(s\\)/.test(document.getElementById('itSubtitle').textContent)"), await rodar("document.getElementById('itSubtitle').textContent"));
  checar('4 linhas na tabela', (await qtdLinhas()) === 4, 'linhas=' + (await qtdLinhas()));
  checar('ordem padrão: supremos primeiro, depois nome', (await nomesLinhas())[0] === 'Capuz Sombrio +3', (await nomesLinhas()).join(','));
  checar('item bloqueado mostra 🔒', await rodar("[...document.querySelectorAll('#itTb tr')].some((l) => /Capuz Sombrio/.test(l.textContent) && l.textContent.includes('🔒'))"));
  checar('equipado mostra "Aeron · Capacete"', await rodar("[...document.querySelectorAll('#itTb tr')].some((l) => /Capuz Sombrio/.test(l.textContent) && l.textContent.includes('Aeron · Capacete'))"));

  // ── busca ──
  await rodar("(() => { const s = document.getElementById('itSearch'); s.value = 'sombrio'; s.dispatchEvent(new Event('input')); return true; })()");
  checar('busca "sombrio" → 1', (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await rodar("(() => { const s = document.getElementById('itSearch'); s.value = 'capacete'; s.dispatchEvent(new Event('input')); return true; })()");
  checar('busca "capacete" pega por slot → 3', (await qtdLinhas()) === 3, 'linhas=' + (await qtdLinhas()));
  await rodar("(() => { const s = document.getElementById('itSearch'); s.value = 'extra'; s.dispatchEvent(new Event('input')); return true; })()");
  checar('busca pega pelo nick → 2', (await qtdLinhas()) === 2, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();

  // ── filtros ──
  checar('chip Supremo → 2 linhas', (await chipClique('#itFiltRara', 'Supremo')) && (await qtdLinhas()) === 2, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();
  checar('chip Mítico → 2 linhas', (await chipClique('#itFiltRara', 'Mítico')) && (await qtdLinhas()) === 2, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();

  checar('select de slot tem Capacete (3)', await rodar("(() => { const o = document.getElementById('itFiltSlot').querySelector('option[value=Capacete]'); return o && o.textContent === 'Capacete (3)'; })()"));
  await rodar("(() => { const s = document.getElementById('itFiltSlot'); s.value = 'Capacete'; s.dispatchEvent(new Event('change')); return true; })()");
  checar('slot Capacete → 3 linhas', (await qtdLinhas()) === 3, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();

  checar('status Crit (contém) → só o Capuz', (await stClique('crit')) && (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await stClique('atk'); // Crit + Atq: ainda só o Capuz (Espada tem Atq sem Crit)
  checar('status Atq+Crit → 1 (exige todos)', (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();

  // ── status de efeito (Capacete/Acessório) ──
  checar('chip de efeito mostra a quantidade', await rodar("[...document.querySelectorAll('#itFiltSt .it-chip')].some((c) => c.dataset.k === 'golpes' && c.textContent === 'Golpes (1)')"));
  checar('status Pder (Capacete) → só o Elmo', (await stClique('pder')) && (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();
  checar('status Golpes+Rec → 1 (todos presentes)', ((await stClique('golpes')) && await stClique('rec')) && (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await stClique('crit'); // o Elmo não tem Crítico numérico → nenhum item tem os três
  checar('mix numérico+efeito sem item comum → vazio', (await qtdLinhas()) === 1 && await rodar("document.querySelector('#itTb tr').textContent.includes('corresponde aos filtros')"), 'linhas=' + (await qtdLinhas()));
  await limparFiltros();
  checar('efeito aparece na linha do item', await rodar("[...document.querySelectorAll('#itTb tr')].some((l) => /Elmo Sagrado/.test(l.textContent) && l.textContent.includes('Pder +54,5%') && l.textContent.includes('Golpes +4'))"));

  await rodar("(() => { const c = document.getElementById('itFiltEq'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()");
  checar('só itens equipados → 2', (await qtdLinhas()) === 2, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();

  // ── favoritos (localStorage, formato da página standalone) ──
  await rodar("(() => { const l = [...document.querySelectorAll('#itTb tr')].find((l) => /Capuz Sombrio/.test(l.textContent)); l.querySelector('.it-star').click(); return true; })()");
  checar('favoritar → contador 1', await rodar("document.getElementById('itNfFav').textContent === '1'"));
  checar('favorito gravado no localStorage', await rodar("(() => { const f = JSON.parse(localStorage.getItem('valor_idle_favoritos_v1') || '{}'); return Object.keys(f).length === 1 && f[Object.keys(f)[0]] === true; })()"));
  await rodar("document.getElementById('itBtnFav').click()");
  checar('filtro de favoritos → 1 linha', (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await rodar("document.getElementById('itBtnFav').click()");
  checar('tirar o filtro volta a 4', (await qtdLinhas()) === 4, 'linhas=' + (await qtdLinhas()));

  // ── CSV (via diálogo de salvar interceptado) ──
  await rodar("document.getElementById('btnItensCsv').click()");
  for (let i = 0; i < 20 && !fs.existsSync(arquivoCsv); i += 1) {
    await new Promise((r) => setTimeout(r, 150));
  }
  const csv = fs.existsSync(arquivoCsv) ? fs.readFileSync(arquivoCsv, 'utf8') : '';
  checar('arquivo CSV gravado', !!csv, arquivoCsv);
  checar('CSV tem cabeçalho + 4 itens', csv.split(/\r?\n/).filter((l) => l.trim()).length === 5 && csv.startsWith('\ufeff'), 'linhas=' + (csv.split(/\r?\n/).length));
  checar('CSV lista o Capuz com status', /\"Capuz Sombrio \+3\"/.test(csv) && /55/.test(csv) && /40/.test(csv), csv.slice(0, 300));
  checar('CSV foi com o resultado filtrado (4)', csv.split(/\r?\n/).filter((l) => l.includes('buslink24')).length === 4, csv);
  fs.rmSync(arquivoCsv, { force: true });

  // ── limpar ──
  await limparFiltros();
  checar('Limpar volta a 4', (await qtdLinhas()) === 4, 'linhas=' + (await qtdLinhas()));

  // ── navegação ──
  await rodar("document.getElementById('btnItensBack').click()");
  checar('← Voltar volta para a grade', await esperar("document.body.dataset.view === 'grid' && document.getElementById('itensView').hidden === true", 'voltou para a grade'));

  await rodar("document.getElementById('btnAudit').click()");
  await rodar("new Promise(r => setTimeout(r, 300))");
  checar('auditoria abriu por cima da grade', await rodar("document.body.dataset.view === 'audit'"));
  await rodar("document.getElementById('btnItens').click()");
  checar('de auditoria → itens direto', await esperar("document.body.dataset.view === 'itens' && document.getElementById('auditView').hidden === true", 'trocou para itens'));
  await rodar("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
  checar('Escape fecha a página de itens', await esperar("document.body.dataset.view === 'grid' && document.getElementById('itensView').hidden === true", 'Escape fechou'));

  // ── vazio sem dados: chama para auditar ──
  await rodar("window.launcher.viClear()");
  await rodar("window.__viItens && window.__viItens.recarregar()");
  checar('estado vazio aparece sem dados', await esperar("!!document.querySelector('.it-vazio-bloco')", 'vazio sem dados'));
  checar('vazio sem dados tem ação para auditar', await rodar("!!document.querySelector('.it-vazio-bloco .it-vazio-acao')"));
  await rodar("document.querySelector('.it-vazio-acao').click()");
  checar('ação do vazio abre a auditoria', await esperar("document.body.dataset.view === 'audit'", 'ação abriu a auditoria'));

  // ── identidade visual aplicada ──
  checar('CTA principal agora dourado', (await rodar("getComputedStyle(document.getElementById('btnEnterAll')).backgroundColor")) === 'rgb(230, 184, 0)');
  checar('sistema de cores dark aplicado', (await rodar("getComputedStyle(document.documentElement).colorScheme")) === 'dark');

  if (errosDoRenderer.length) checar('sem erros de console no renderer', false, errosDoRenderer.slice(0, 3).join(' | '));

  janela.destroy();
}

app.whenReady().then(async () => {
  let erroFatal = '';
  try {
    await principal();
  } catch (err) {
    erroFatal = (err && err.stack) || String(err);
  }

  const falhas = resultados.filter((r) => !r.ok);
  for (const r of resultados) console.log(`${r.ok ? 'ok  ' : 'FALHA'} ${r.nome}${r.extra ? ' -> ' + r.extra : ''}`);
  if (erroFatal) console.log('ERRO FATAL:', erroFatal);
  console.log(`\n${resultados.length - falhas.length}/${resultados.length} verificações passaram`);

  try { fs.rmSync(usuarioData, { recursive: true, force: true }); } catch (_) { /* arquivo ainda travado pelo Chromium */ }
  app.exit(falhas.length || erroFatal ? 1 : 0);
});
