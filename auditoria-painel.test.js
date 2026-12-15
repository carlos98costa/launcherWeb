'use strict';

/**
 * Teste do painel de auditoria rodando no Electron de verdade.
 *
 * Sobe a janela do launcher (oculta) com o preload real, semeia o arquivo da
 * auditoria e dirige o painel: contadores, filtros, expansão de heróis, import,
 * export (JSON/CSV, com o diálogo de salvar interceptado) e remoção.
 *
 *   npx electron auditoria-painel.test.js
 */

const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarStore } = require('./auditoria-store.js');
const { registrarIpcAuditoria } = require('./auditoria-ipc.js');

const usuarioData = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-painel-'));
const arquivoCsv = path.join(usuarioData, 'export.csv');
const arquivoJson = path.join(usuarioData, 'export.json');

app.setPath('userData', usuarioData);
app.disableHardwareAcceleration();

const { FIXTURES } = require('./auditoria-fixtures.js');

const resultados = [];
function checar(nome, condicao, extra) {
  resultados.push({ nome, ok: !!condicao, extra: condicao ? '' : String(extra === undefined ? 'condição falsa' : extra) });
}

async function principal() {
  // mesmos handlers do app (o teste não roda o main.js, para não abrir janela nem carregar o jogo)
  registrarIpcAuditoria({ ipcMain, dialog, BrowserWindow, app, dataDir: usuarioData });
  ipcMain.handle('config:get', () => JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8')));
  ipcMain.handle('config:set', () => JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8')));
  ipcMain.handle('session:clearAccount', () => true);
  ipcMain.handle('session:clearAll', () => true);
  ipcMain.handle('extensions:getGuestPreloadUrl', () => '');
  ipcMain.handle('extensions:getSampleToolsBundle', () => null);
  ipcMain.handle('popout:closeAll', () => true);
  ipcMain.handle('popout:close', () => true);

  // semeia o arquivo como se o painel já tivesse importado antes
  const store = criarStore(usuarioData);
  store.mesclar(FIXTURES);

  // evita que as abas da grade tentem abrir o jogo de verdade
  fs.writeFileSync(path.join(usuarioData, 'config.json'), JSON.stringify({ lastUrl: '', accountCount: 1, accountUrls: {}, openAccounts: [1] }), 'utf8');

  dialog.showSaveDialog = async (_janela, opcoes) => ({
    canceled: false,
    filePath: String(opcoes.defaultPath || '').endsWith('.csv') ? arquivoCsv : arquivoJson,
  });

  const janela = new BrowserWindow({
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

  await janela.loadFile(path.join(__dirname, 'index.html'));
  const rodar = (codigo) => janela.webContents.executeJavaScript(codigo, true);
  await rodar('new Promise(r => setTimeout(r, 400))');

  // o painel existe e começa escondido
  checar('painel presente no HTML', await rodar("!!document.getElementById('auditView')"));
  checar('painel começa escondido', await rodar("document.getElementById('auditView').hidden === true"));
  checar('grade visível no início', await rodar("document.body.dataset.view === 'grid'"));

  // abre o painel
  await rodar("document.getElementById('btnAudit').click()");
  await rodar('new Promise(r => setTimeout(r, 400))');
  checar('painel abriu', await rodar("document.body.dataset.view === 'audit' && document.getElementById('auditView').hidden === false"));

  const linhas = await rodar("document.querySelectorAll('#auditRows tr.audit-row').length");
  checar('6 contas listadas', linhas === 6, 'linhas=' + linhas);

  const cartoes = await rodar("Object.fromEntries([...document.querySelectorAll('#auditStats .audit-card')].map(c => [c.querySelector('span').textContent, c.querySelector('b').textContent]))");
  checar('boas = 1', cartoes['boas (≥1 supremo)'] === '1', JSON.stringify(cartoes));
  checar('ruins = 2', cartoes['ruins (sem supremo)'] === '2', JSON.stringify(cartoes));
  checar('taxa de supremo = 33,3%', cartoes['taxa de supremo'] === '33,3%', JSON.stringify(cartoes));
  // 7 (Thiago) + 11 (Amanda) + 6 (Antiga) + 2 heróis da parcial (itens dela são null) = 26
  checar('míticos somados = 26', cartoes['míticos'] === '26', JSON.stringify(cartoes));
  checar('supremos somados = 2', cartoes['supremos'] === '2', JSON.stringify(cartoes));
  checar('sem veredito = 2', cartoes['sem veredito'] === '2', JSON.stringify(cartoes));

  const vereditos = await rodar("[...document.querySelectorAll('#auditRows .audit-badge')].map(b => b.textContent)");
  checar('avaliação parcial tem veredito próprio', vereditos.includes('Parcial'), vereditos.join(','));
  checar('conta antiga (contagens na raiz) aparece como conta normal', vereditos.filter((v) => v === 'Ruim').length === 2, vereditos.join(','));

  // filtros
  await rodar("(()=>{const s=document.getElementById('auditStatus');s.value='boa';s.dispatchEvent(new Event('change'))})()");
  const soBoas = await rodar("document.querySelectorAll('#auditRows tr.audit-row').length");
  checar('filtro "só boas" mostra 1', soBoas === 1, 'linhas=' + soBoas);

  await rodar("(()=>{const s=document.getElementById('auditStatus');s.value='parcial';s.dispatchEvent(new Event('change'))})()");
  checar('filtro "só parcial" mostra 1', (await rodar("document.querySelectorAll('#auditRows tr.audit-row').length")) === 1);

  await rodar("(()=>{const s=document.getElementById('auditStatus');s.value='todas';s.dispatchEvent(new Event('change'));const b=document.getElementById('auditSearch');b.value='naja';b.dispatchEvent(new Event('input'))})()");
  const busca = await rodar("document.querySelectorAll('#auditRows tr.audit-row').length");
  checar('busca por herói (naja) acha a conta', busca === 1, 'linhas=' + busca);

  await rodar("(()=>{const b=document.getElementById('auditSearch');b.value='';b.dispatchEvent(new Event('input'))})()");

  // ordenação por supremos: Amanda (2) primeiro
  await rodar("(()=>{const s=document.getElementById('auditSort');s.value='supremos';s.dispatchEvent(new Event('change'))})()");
  const primeiro = await rodar("document.querySelector('#auditRows .audit-cell-conta b').textContent");
  checar('ordenação por supremos põe AmandaRocha391 em 1º', primeiro === 'AmandaRocha391', primeiro);

  // expansão de heróis
  await rodar("document.querySelector('#auditRows .audit-btn-expand').click()");
  await rodar('new Promise(r => setTimeout(r, 120))');
  const nomes = await rodar("[...document.querySelectorAll('#auditRows tr.audit-row-detail .audit-hero-nome')].map(e => e.textContent)");
  checar('detalhe da conta boa mostra os heróis', nomes.includes('Naja') && nomes.includes('Karen'), nomes.join(','));
  const raridades = await rodar("[...document.querySelectorAll('#auditRows tr.audit-row-detail .audit-hero-rar')].map(e => e.textContent)");
  checar('raridade do herói supremo aparece', raridades.includes('Supremo'), raridades.join(','));
  const potenciais = await rodar("[...document.querySelectorAll('#auditRows tr.audit-row-detail .audit-hero-pot small')].map(e => e.textContent)");
  checar('potencial com faixa aparece (94 · Fenomenal)', potenciais.some((t) => t.startsWith('94') && t.includes('Fenomenal')), potenciais.join(' | '));

  // conta com herói sem leitura mostra o motivo (isola a conta do Thiago pela busca)
  await rodar("(()=>{const b=document.getElementById('auditSearch');b.value='thiago';b.dispatchEvent(new Event('input'));return true})()");
  await rodar('new Promise(r => setTimeout(r, 120))');
  await rodar("(()=>{document.querySelector('#auditRows .audit-btn-expand').click();return true})()");
  await rodar('new Promise(r => setTimeout(r, 120))');
  const erros = await rodar("[...document.querySelectorAll('#auditRows .audit-hero-erro')].map(e => e.textContent)");
  checar('herói sem leitura mostra o erro registrado', erros.some((t) => /card do herói não encontrado/.test(t)), erros.join(' | '));

  // exportação CSV e JSON (diálogo interceptado)
  await rodar("document.getElementById('btnAuditExportCsv').click()");
  await rodar('new Promise(r => setTimeout(r, 400))');
  const csv = fs.existsSync(arquivoCsv) ? fs.readFileSync(arquivoCsv, 'utf8') : '';
  const linhasCsv = csv.split('\r\n');
  checar('CSV exportado com 6 contas + cabeçalho', linhasCsv.length === 7, 'linhas=' + linhasCsv.length);
  checar('CSV começa com BOM (acentos no Excel)', csv.charCodeAt(0) === 0xfeff);
  checar('CSV tem cabeçalho esperado', linhasCsv[0].includes('nick;email;status;veredito'), linhasCsv[0]);
  checar('CSV não expõe senhas', !csv.includes('senhaUm') && !csv.includes('senhaDois'));
  checar('CSV traz os heróis supremos por nome', csv.includes('Naja'));

  await rodar("document.getElementById('btnAuditExportJson').click()");
  await rodar('new Promise(r => setTimeout(r, 400))');
  const json = JSON.parse(fs.readFileSync(arquivoJson, 'utf8'));
  checar('JSON exportado com as 6 contas', json.registros.length === 6, 'total=' + (json.registros && json.registros.length));
  checar('JSON mantém senha para reabrir a conta', json.registros.some((r) => r.pw === 'senhaDois'));

  // limpa a busca do passo anterior antes de contar as linhas
  await rodar("(()=>{const b=document.getElementById('auditSearch');b.value='';b.dispatchEvent(new Event('input'));return true})()");

  // importar um arquivo novo pelo input de verdade
  const novo = { email: 'importada@buslink24.com', pw: 'senhaNova', nick: 'Importada', uid: 'UID_IMPORT', status: 'boa', criadoEm: 1797300000000, atualizadoEm: 1797300000000, contagens: { fonte: 'perfil do jogo', miticos: { itens: 1, herois: 0, total: 1 }, supremos: { itens: 0, herois: 1, total: 1 } }, herois: [{ id: 3, nome: 'Rey', r: 6, raridade: 'Supremo' }] };
  await rodar(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(JSON.stringify([novo]))}], 'auditoria.json', { type: 'application/json' }));
    const input = document.getElementById('auditFile');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await rodar('new Promise(r => setTimeout(r, 500))');
  const depoisDoImport = await rodar("document.querySelectorAll('#auditRows tr.audit-row').length");
  checar('import pelo input soma a conta nova', depoisDoImport === 7, 'linhas=' + depoisDoImport);
  const contasComSupremo = await rodar("[...document.querySelectorAll('#auditRows .audit-badge')].filter(b => b.textContent === 'Boa').length");
  checar('import atualiza a contagem de boas (2)', contasComSupremo === 2, 'boas=' + contasComSupremo);

  // importar o mesmo arquivo de novo não duplica
  await rodar(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([${JSON.stringify(JSON.stringify([novo]))}], 'auditoria.json', { type: 'application/json' }));
    const input = document.getElementById('auditFile');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await rodar('new Promise(r => setTimeout(r, 500))');
  checar('reimportar não duplica', (await rodar("document.querySelectorAll('#auditRows tr.audit-row').length")) === 7);

  // remoção (confirm interceptado na página)
  await rodar('(() => { window.confirm = () => true; return true; })()');
  await rodar("document.querySelector('#auditRows .audit-act.danger').click()");
  await rodar('new Promise(r => setTimeout(r, 400))');
  const depoisDeRemover = await rodar("document.querySelectorAll('#auditRows tr.audit-row').length");
  checar('remover tira a linha do painel', depoisDeRemover === 6, 'linhas=' + depoisDeRemover);

  // o que ficou salvo no disco
  const salvo = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8'));
  checar('arquivo salvo tem 6 registros', salvo.registros.length === 6, 'total=' + salvo.registros.length);
  checar('arquivo salvo guarda a conta importada', salvo.registros.some((r) => r.uid === 'UID_IMPORT'));

  // volta para a grade
  await rodar("document.getElementById('btnAuditBack').click()");
  await rodar('new Promise(r => setTimeout(r, 200))');
  checar('botão ← Contas volta para a grade', await rodar("document.body.dataset.view === 'grid' && document.getElementById('auditView').hidden === true"));

  // reabrir pelo botão da barra
  await rodar("document.getElementById('btnAudit').click()");
  await rodar('new Promise(r => setTimeout(r, 200))');
  checar('botão Auditoria reabre o painel', await rodar("document.body.dataset.view === 'audit'"));

  const errosPainel = await rodar("(() => { const t = document.getElementById('auditToast'); return t ? t.textContent : ''; })()");
  if (errosPainel && /Não consegui|Falha/.test(errosPainel)) checar('nenhum erro de painel', false, errosPainel);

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

  fs.rmSync(usuarioData, { recursive: true, force: true });
  app.exit(falhas.length || erroFatal ? 1 : 0);
});
