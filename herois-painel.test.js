'use strict';

/**
 * Teste da página "Buscar heróis" (Supremo & Mítico) rodando no Electron de verdade.
 *
 * Sobe a janela do launcher (oculta) com o preload real, semeia a auditoria com as
 * fixtures e dirige a página: abrir/fechar, contadores, busca, filtros (raridade,
 * atributo principal, potencial, equipado), favoritos persistidos, CSV via diálogo
 * de salvar interceptado, botões Limpar/Voltar e a troca visão↔auditoria.
 *
 *   npx electron herois-painel.test.js
 */

const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarStore } = require('./auditoria-store.js');
const { registrarIpcAuditoria } = require('./auditoria-ipc.js');
const { criarExtensoes } = require('./extensoes.js');

const usuarioData = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-herois-'));
const arquivoCsv = path.join(usuarioData, 'herois-filtrados.csv');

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

  const store = criarStore(usuarioData);
  store.mesclar([...FIXTURES]);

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

  const qtdLinhas = () => rodar("document.querySelectorAll('#hrTb tr').length");
  const nomesLinhas = () => rodar("[...document.querySelectorAll('#hrTb .hr-nome')].map(n => n.textContent)");
  const limparFiltros = () => rodar("document.getElementById('hrBtnLimpar').click()");
  const chipClique = (sel, v) => rodar(`(() => { const c = [...document.querySelectorAll('${sel} .hr-chip')].find((x) => x.dataset.v === ${JSON.stringify(v)}); if (!c) return false; c.click(); return true; })()`);

  // ── página existe e começa escondida ──
  checar('página existe no HTML', await rodar("!!document.getElementById('heroisView')"));
  checar('página começa escondida', await rodar("document.getElementById('heroisView').hidden === true"));
  checar('botão Heróis na toolbar', await rodar("!!document.getElementById('btnHerois')"));
  checar('começa na grade', await rodar("document.body.dataset.view === 'grid'"));

  // ── abre a página ──
  await rodar("document.getElementById('btnHerois').click()");
  await esperar("document.getElementById('heroisView').hidden === false", 'página abriu');
  checar('visão heróis esconde a grade por CSS', await rodar("document.body.dataset.view === 'herois' && getComputedStyle(document.getElementById('grid')).display === 'none'"));
  checar('botão Heróis fica ativo', await rodar("document.getElementById('btnHerois').classList.contains('is-active')"));

  // fixtures: Naja (supremo, pot 94), Aeron (87), Isa (82), Karen (42), Brax (36, com a espada equipada)
  await esperar("document.getElementById('hrNtot').textContent === '5'", '5 heróis carregados da auditoria');
  checar('total = 5 heróis', await rodar("document.getElementById('hrNtot').textContent === '5'"));
  checar('subtítulo: 1 supremo, 4 míticos em 3 contas', await rodar("/5 herói\\(s\\) lido\\(s\\) em 3 conta\\(s\\) · 1 supremo\\(s\\) · 4 mítico\\(s\\)/.test(document.getElementById('hrSubtitle').textContent)"), await rodar("document.getElementById('hrSubtitle').textContent"));
  checar('5 linhas na tabela', (await qtdLinhas()) === 5, 'linhas=' + (await qtdLinhas()));
  checar('ordem padrão: supremo primeiro, depois potencial', (await nomesLinhas())[0] === 'Naja' && (await nomesLinhas())[1] === 'Aeron', (await nomesLinhas()).join(','));
  checar('raridade nas cores do jogo (sup/mit)', await rodar("!!document.querySelector('#hrTb .hr-rara-sup') && !!document.querySelector('#hrTb .hr-rara-mit')"));
  checar('atributo principal realçado (Brax tem ATQ principal)', await rodar("[...document.querySelectorAll('#hrTb tr')].some((l) => /Brax/.test(l.textContent) && l.querySelector('.hr-atributo.is-principal') && l.textContent.includes('ATQ'))"));
  checar('item equipado aparece na linha do Brax', await rodar("[...document.querySelectorAll('#hrTb tr')].some((l) => /Brax/.test(l.textContent) && l.textContent.includes('Espada e Escudo +7'))"));

  // ── busca ──
  await rodar("(() => { const s = document.getElementById('hrSearch'); s.value = 'naja'; s.dispatchEvent(new Event('input')); return true; })()");
  checar('busca "naja" → 1', (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await rodar("(() => { const s = document.getElementById('hrSearch'); s.value = 'thiago'; s.dispatchEvent(new Event('input')); return true; })()");
  checar('busca pelo nick (thiago) → 2', (await qtdLinhas()) === 2, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();

  // ── filtros ──
  checar('chip Supremo → 1 linha', (await chipClique('#hrFiltRara', 'Supremo')) && (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();
  checar('chip Mítico → 4 linhas', (await chipClique('#hrFiltRara', 'Mítico')) && (await qtdLinhas()) === 4, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();
  checar('chip atributo principal ATQ → 2 (Brax e Naja)', (await chipClique('#hrFiltAtrib', 'atk')) && (await qtdLinhas()) === 2, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();

  checar('select de potencial tem as faixas dos dados', await rodar("(() => { const o = document.getElementById('hrFiltPot').querySelector('option[value=\"87\"]'); return o && o.textContent === '≥ 87'; })()"));
  await rodar("(() => { const s = document.getElementById('hrFiltPot'); s.value = '87'; s.dispatchEvent(new Event('change')); return true; })()");
  checar('potencial ≥ 87 → 2 (Aeron e Naja)', (await qtdLinhas()) === 2, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();

  await rodar("document.getElementById('hrFiltEq').click()");
  checar('só heróis com itens equipados → 1 (Brax)', (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await limparFiltros();

  // ── favoritos ──
  await rodar("[...document.querySelectorAll('#hrTb .hr-star')][0].click()");
  checar('favoritar → contador 1', await esperar("document.getElementById('hrNfFav').textContent === '1'", 'contador de favoritos'));
  checar('favorito gravado no localStorage', await rodar("(JSON.parse(localStorage.getItem('valor_idle_favoritos_herois_v1') || '{}')) && Object.keys(JSON.parse(localStorage.getItem('valor_idle_favoritos_herois_v1'))).some((k) => k.endsWith('|Naja'))"));
  await rodar("document.getElementById('hrBtnFav').click()");
  checar('filtro de favoritos → 1 linha', (await qtdLinhas()) === 1, 'linhas=' + (await qtdLinhas()));
  await rodar("[...document.querySelectorAll('#hrTb .hr-star')][0].click()");
  checar('tirar o favorito zera o contador (vazio de favoritos)', await esperar("document.getElementById('hrNfFav').textContent === '0' && /Nenhum herói favoritado corresponde/.test(document.getElementById('hrTb').textContent)", 'vazio de favoritos'));
  await rodar("document.getElementById('hrBtnFav').click()");
  checar('sem filtro de favoritos volta a 5', await esperar("document.querySelectorAll('#hrTb tr').length === 5", 'voltou ao todo'));
  await limparFiltros();

  // ── CSV ──
  await rodar("document.getElementById('btnHeroisCsv').click()");
  let csvOk = false;
  for (let i = 0; i < 20 && !csvOk; i += 1) {
    await rodar('new Promise(r => setTimeout(r, 150))');
    csvOk = fs.existsSync(arquivoCsv);
  }
  checar('arquivo CSV gravado', csvOk);
  if (fs.existsSync(arquivoCsv)) {
    const conteudo = fs.readFileSync(arquivoCsv, 'utf8');
    const linhas = conteudo.replace(/^\ufeff/, '').split('\r\n').filter(Boolean);
    checar('CSV tem cabeçalho + 5 heróis', linhas.length === 6, 'linhas=' + linhas.length);
    checar('CSV com colunas de herói', /Raridade;Herói;Poder;Potencial;Faixa;Atributo principal;Itens equipados;Nick;Conta/.test(linhas[0]), linhas[0]);
    checar('CSV lista a Naja como supremo', linhas.some((l) => /Naja/.test(l) && /Supremo/.test(l)));
  }

  await limparFiltros();
  checar('Limpar volta a 5', (await qtdLinhas()) === 5, 'linhas=' + (await qtdLinhas()));

  // ── navegação ──
  await rodar("document.getElementById('btnHeroisBack').click()");
  checar('← Contas volta para a grade', await esperar("document.body.dataset.view === 'grid' && document.getElementById('heroisView').hidden === true", 'voltou'));
  await rodar("document.getElementById('btnAudit').click()");
  await rodar('new Promise(r => setTimeout(r, 300))');
  checar('auditoria abriu por cima da grade', await rodar("document.body.dataset.view === 'audit'"));
  await rodar("document.getElementById('btnHerois').click()");
  checar('de auditoria → heróis direto', await esperar("document.body.dataset.view === 'herois' && document.getElementById('auditView').hidden === true", 'trocou para heróis'));
  await rodar("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
  checar('Escape fecha a página de heróis', await esperar("document.body.dataset.view === 'grid' && document.getElementById('heroisView').hidden === true", 'Escape fechou'));

  // ── vazio sem dados: chama para auditar ──
  await rodar('window.launcher.viClear()');
  await rodar('window.__viHerois && window.__viHerois.recarregar()');
  checar('estado vazio aparece sem dados', await esperar("!!document.querySelector('.hr-vazio-bloco')", 'vazio sem dados'));
  checar('vazio sem dados tem ação para auditar', await rodar("!!document.querySelector('.hr-vazio-bloco .hr-vazio-acao')"));
  await rodar("document.querySelector('.hr-vazio-acao').click()");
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
