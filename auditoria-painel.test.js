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
const http = require('http');
const os = require('os');
const path = require('path');
const { criarStore } = require('./auditoria-store.js');
const { registrarIpcAuditoria } = require('./auditoria-ipc.js');
const { criarExtensoes } = require('./extensoes.js');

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
  // bundle de verdade (mesmo módulo do app), lendo o config.json desta execução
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

  // erros do renderer aparecem no relatório em vez de sumirem
  const errosDoRenderer = [];
  janela.webContents.on('console-message', (_evento, nivel, mensagem) => {
    if (/error|Erro|Error/.test(String(mensagem)) || nivel === 3) errosDoRenderer.push(String(mensagem));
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
  checar('herói lendário (registro antigo) não aparece: só míticos e supremos', !nomes.includes('Koda') && !(await rodar("document.querySelector('#auditRows tr.audit-row-detail').textContent")).includes('lendários'), nomes.join(','));

  // filtro por raridade + potencial do herói
  const filtrarHeroi = async (rar, pot) => {
    await rodar(`(()=>{const a=document.getElementById('auditHeroiRar');a.value=${JSON.stringify(rar)};a.dispatchEvent(new Event('change'));const p=document.getElementById('auditHeroiPot');p.value=${JSON.stringify(pot)};p.dispatchEvent(new Event('change'));return true})()`);
    return rodar("[...document.querySelectorAll('#auditRows tr.audit-row .audit-cell-conta b')].map(b => b.textContent).sort().join(',')");
  };
  const supremos90 = await filtrarHeroi('6', '90');
  checar('filtro supremos com potencial acima de 90 acha só a conta da Naja (94)', supremos90 === 'AmandaRocha391', supremos90);
  const miticos80 = await filtrarHeroi('5', '80');
  checar('filtro míticos ou supremos acima de 80 (Aeron 87, Naja 94, Isa 82)', miticos80 === 'AmandaRocha391,ContaParcial,ThiagoSantos503', miticos80);
  const supremosQualquer = await filtrarHeroi('6', '0');
  checar('filtro só supremos, qualquer potencial', supremosQualquer === 'AmandaRocha391', supremosQualquer);
  const qualquer95 = await filtrarHeroi('todos', '90');
  checar('potencial acima de 90 ignora o lendário de 99', qualquer95 === 'AmandaRocha391', qualquer95);
  await filtrarHeroi('todos', '0');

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
  const novo = { email: 'importada@buslink24.com', pw: 'senhaNova', nick: 'Importada', uid: 'UID_IMPORT', status: 'boa', criadoEm: Date.now() - 10 * 60e3, atualizadoEm: Date.now() - 10 * 60e3, contagens: { fonte: 'perfil do jogo', miticos: { itens: 1, herois: 0, total: 1 }, supremos: { itens: 0, herois: 1, total: 1 } }, herois: [{ id: 3, nome: 'Rey', r: 6, raridade: 'Supremo' }] };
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

  /* ---- terceira extensão: auditor do Valor Idle ---- */

  const bundle = await rodar('window.launcher.getSampleToolsBundle()');
  checar(
    'bundle traz os três scripts',
    typeof bundle.earlyCode === 'string' && typeof bundle.lateCode === 'string' && typeof bundle.viAuditCode === 'string',
    Object.keys(bundle || {}).join(','),
  );
  checar('bundle do auditor expõe o gancho do launcher', bundle.viAuditCode.includes('__viAuditor'));
  checar('bundle do auditor roda em modo launcher (painel recolhido)', bundle.viAuditCode.includes('__launcherViAudit'));
  checar('auditor começa ligado', bundle.viAuditEnabled === true);

  await rodar(
    "(async () => { await window.launcher.setConfig({ viAuditEnabled: false }); await window.launcher.invalidateScriptCache(); return true; })()",
  );
  const semAuditor = await rodar('window.launcher.getSampleToolsBundle()');
  checar('desligar o auditor tira o script do bundle', semAuditor.viAuditCode === null && semAuditor.viAuditEnabled === false);
  await rodar(
    "(async () => { await window.launcher.setConfig({ viAuditEnabled: true }); await window.launcher.invalidateScriptCache(); return true; })()",
  );

  /* página local servindo de "aba": o preload do launcher roda de verdade nela */
  // sem "stub=1" a página é só um site qualquer; com o parâmetro ela finge ser o jogo,
  // que é o caso em que o auditor precisa aceitar rodar fora do host real.
  const servidor = http.createServer((req, res) => {
    const fingeOJogo = /(^|[?&])stub=1(&|$)/.test(req.url || '');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>aba de teste</title>' +
        (fingeOJogo
          ? '<script>window.__viForcarHost = true; window.__VI = { ACCT: () => ({ user: null }) };<\/script>'
          : '') +
        '</head><body><p>página local</p></body></html>',
    );
  });
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  const urlDaAba = `http://127.0.0.1:${servidor.address().port}/?viTeste=1`;

  const aba = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: extensoes.caminhos.guestPreload,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await aba.loadURL(urlDaAba);
  const naAba = (codigo) => aba.webContents.executeJavaScript(codigo, true);
  await naAba('new Promise(r => setTimeout(r, 300))');

  checar(
    'fora do jogo o auditor não se ativa (mesmo com o preload rodando)',
    (await naAba('typeof window.__viAuditor')) === 'undefined',
  );

  // O preload já injetou o auditor nesta aba (viTeste=1), mas o script recusou rodar
  // por não ser o host do jogo. Com a costura de host ligada, uma nova injeção —
  // como aconteceria ao recarregar a página — precisa ativar o auditor.
  await naAba('window.__viForcarHost = true; window.__launcherViAudit = false; window.__VI = { ACCT: () => ({ user: null }) }; true');
  await naAba(bundle.viAuditCode);
  await naAba('new Promise(r => setTimeout(r, 600))');
  checar('injetado pelo launcher, o auditor se ativa', (await naAba('typeof window.__viAuditor')) === 'object');
  checar(
    'painel do jogo nasce recolhido num botãozinho (não tampa o game)',
    await naAba("!!document.getElementById('viAudMini') && !document.getElementById('viAud')"),
  );
  checar('gancho responde com o estado da maratona', (await naAba('JSON.stringify(window.__viAuditor.estado())')).includes('"ativo"'));

  checar('iniciar() pelo launcher dá partida', (await naAba('window.__viAuditor.iniciar(4)')) === 'iniciada');
  await naAba('new Promise(r => setTimeout(r, 500))');
  checar('estado passa a "rodando"', (await naAba('window.__viAuditor.estado().ativo')) === true);
  const registrosDaAba = await naAba("JSON.parse(localStorage.getItem('vi_auditoria') || '[]').length");
  checar('a maratona já registrou a primeira conta', registrosDaAba >= 1, 'registros=' + registrosDaAba);
  checar('iniciar() de novo recusa', (await naAba('window.__viAuditor.iniciar(4)')) === 'já está rodando');
  checar('parar() interrompe', (await naAba('window.__viAuditor.parar()')) === 'parada');
  checar('estado volta a "parada"', (await naAba('window.__viAuditor.estado().ativo')) === false);

  /* a aba empurra o log sozinha: preload -> main -> arquivo -> painel */
  const linhasAntes = await rodar("document.querySelectorAll('#auditRows tr.audit-row').length");
  const contaDaAba = {
    uid: 'UID_SYNC',
    email: 'vindadaaba@buslink24.com',
    pw: 'senhaDaAba',
    nick: 'VindaDaAba',
    status: 'boa',
    criadoEm: Date.now() - 5 * 60e3,
    atualizadoEm: Date.now() - 5 * 60e3,
    contagens: { fonte: 'perfil do jogo', miticos: { itens: 3, herois: 1, total: 4 }, supremos: { itens: 0, herois: 1, total: 1 } },
    herois: [{ id: 5, nome: 'Elyon', r: 6, raridade: 'Supremo', poder: '1,1K', poderNumero: 1100, poderAproximado: true, potencial: 91, potencialFaixa: 'Fenomenal' }],
  };
  await naAba(`localStorage.setItem('vi_auditoria', ${JSON.stringify(JSON.stringify([contaDaAba]))})`);
  await new Promise((r) => setTimeout(r, 4200)); // o preload empurra a primeira vez em ~2,5s

  const salvoComSync = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8'));
  checar('a aba empurra a auditoria para o launcher sozinha', salvoComSync.registros.some((r) => r.uid === 'UID_SYNC'));
  const linhasDepois = await rodar("document.querySelectorAll('#auditRows tr.audit-row').length");
  checar('painel ganha a conta nova sem clique', linhasDepois === linhasAntes + 1, `${linhasAntes} -> ${linhasDepois}`);
  checar('aviso de conta nova aparece', /conta\(s\) nova\(s\)/.test(await rodar("(document.getElementById('auditToast') || {}).textContent || ''")));

  // a mesma conta empurrada de novo não duplica
  await naAba(`localStorage.setItem('vi_auditoria', ${JSON.stringify(JSON.stringify([{ ...contaDaAba, atualizadoEm: Date.now() - 4 * 60e3 }]))})`);
  await new Promise((r) => setTimeout(r, 4200));
  checar('empurrar a mesma conta de novo não duplica', (await rodar("document.querySelectorAll('#auditRows tr.audit-row').length")) === linhasDepois);

  /* a mesma integração pela grade do launcher: "Entrar em todas" -> painel acompanha a aba */
  const urlComJogo = urlDaAba.replace('?viTeste=1', '?viTeste=1&stub=1');
  await rodar(`(() => { document.getElementById('urlInput').value = ${JSON.stringify(urlComJogo)}; document.getElementById('btnEnterAll').click(); return true; })()`);
  await new Promise((r) => setTimeout(r, 2500)); // aba navega e o auditor entra
  await rodar("document.getElementById('btnAuditBack').click()"); // fecha
  await rodar("document.getElementById('btnAudit').click()"); // reabre e liga o acompanhamento
  await new Promise((r) => setTimeout(r, 1500));
  const statusMaratona = await rodar("document.getElementById('auditRunStatus').textContent");
  checar('painel acompanha a maratona da aba em foco', /parada \(0\/4\)/.test(statusMaratona), statusMaratona);
  checar('aba do launcher recebeu o auditor do bundle', (await rodar("document.querySelector('#grid webview').executeJavaScript('typeof window.__viAuditor', true)")) === 'object');


  aba.destroy();
  servidor.close();

  /* ---- itens na ficha da conta ---- */

  await rodar("(()=>{const b=document.getElementById('auditSearch');b.value='thiago';b.dispatchEvent(new Event('input'));return true})()");
  await rodar('new Promise(r => setTimeout(r, 120))');
  await rodar("(() => { const jaAberto = [...document.querySelectorAll('#auditRows tr.audit-row-detail')].some((r) => /Espada e Escudo/.test(r.textContent)); if (!jaAberto) document.querySelector('#auditRows .audit-btn-expand').click(); return true; })()");
  await rodar('new Promise(r => setTimeout(r, 150))');

  const itensDoDetalhe = await rodar("[...document.querySelectorAll('#auditRows .audit-item')].map(i => i.querySelector('.audit-item-nome').textContent)");
  checar('itens supremos/míticos aparecem na ficha', itensDoDetalhe.includes('Espada e Escudo +7') && itensDoDetalhe.includes('Diadema Arcano'), itensDoDetalhe.join(','));
  const linhasDoItem = await rodar("[...document.querySelectorAll('#auditRows .audit-item-linhas')].map(i => i.textContent)");
  checar('atributos do item vêm do texto do jogo', linhasDoItem.some((t) => t.includes('+412 Ataque') && t.includes('+318 Defesa')), linhasDoItem.join(' | '));
  const equipados = await rodar("[...document.querySelectorAll('#auditRows .audit-item-eq')].map(i => i.textContent)");
  checar('item mostra em qual herói está equipado', equipados.some((t) => t.includes('Brax')), equipados.join(','));
  const titulosItens = await rodar("[...document.querySelectorAll('#auditRows .audit-itens .audit-herois-titulo')].map(i => i.textContent)");
  checar('itens separados por raridade', titulosItens.some((t) => /Itens supremos \(1\)/.test(t)) && titulosItens.some((t) => /Itens míticos \(1\)/.test(t)), titulosItens.join(' | '));
  const itensDoHeroi = await rodar("[...document.querySelectorAll('#auditRows .audit-hero-itens')].map(i => i.textContent)");
  checar('herói lista os itens que está usando', itensDoHeroi.some((t) => t.includes('Espada e Escudo +7')), itensDoHeroi.join(','));

  const chips = await rodar("JSON.stringify([...document.querySelectorAll('#auditRows .audit-atributos .audit-atributo')].map(s => [s.querySelector('i').textContent, s.querySelector('b').textContent, (s.querySelector('small')||{}).textContent || '', s.classList.contains('is-principal')]))");
  const lidos = JSON.parse(chips);
  checar('os 6 atributos do herói aparecem na ficha', lidos.length === 6, chips);
  checar('atributos com o valor de cada um (abreviações do jogo)', JSON.stringify(lidos.map((l) => l[0])) === JSON.stringify(['ATQ', 'DEF', 'VAT', 'VMO', 'CRT', 'SUP']), chips);
  const atq = lidos.find((l) => l[0] === 'ATQ');
  checar('valor do atributo e bônus dos itens', atq && atq[1] === '412' && atq[2] === '+7' && atq[3] === true, JSON.stringify(atq));
  const sup = lidos.find((l) => l[0] === 'SUP');
  checar('atributo sem principal não fica destacado', sup && sup[3] === false && sup[1] === '210', JSON.stringify(sup));
  const semAtributos = await rodar("document.querySelectorAll('#auditRows .audit-atributos').length");
  checar('só o herói com atributos lidos mostra a linha', semAtributos === 1, 'linhas de atributos=' + semAtributos);
  const seloCupons = await rodar("(() => { const b = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /ThiagoSantos503/.test(r.textContent)); return b ? (b.querySelector('.audit-cupom-tag') || {}).textContent || '' : ''; })()");
  checar('linha mostra quantos cupons a conta já resgatou', /7\/10/.test(seloCupons), seloCupons);
  const cuponsNaFicha = JSON.parse(await rodar("JSON.stringify([...document.querySelectorAll('#auditRows .audit-cupom')].map((c) => [c.textContent, c.className]))"));
  checar('ficha lista os 10 cupons com o resultado de cada um', cuponsNaFicha.length === 10, JSON.stringify(cuponsNaFicha.map((c) => c[0])));
  const porCodigo = Object.fromEntries(cuponsNaFicha.map(([texto, classe]) => [texto.replace(/^[^A-Z0-9]+/, ''), classe]));
  checar('cupom resgatado vem marcado', /is-ok/.test(porCodigo.BETA2ON || ''), porCodigo.BETA2ON);
  checar('cupom já usado e cupom inválido ficam registrados', /is-ja-usado/.test(porCodigo.ISATEAMO || '') && /is-invalido/.test(porCodigo.BETA3K || ''), JSON.stringify([porCodigo.ISATEAMO, porCodigo.BETA3K]));
  checar('cupom novo aparece como pendente', /is-pendente/.test(porCodigo.BEMVINDOVLAD || ''), porCodigo.BEMVINDOVLAD);
  checar('cupom resolvido sem prêmio não fica vermelho de erro', /is-fechado/.test(porCodigo.ISATEAMO || '') && /is-fechado/.test(porCodigo.BETA3K || ''), JSON.stringify([porCodigo.ISATEAMO, porCodigo.BETA3K]));
  const tituloCupons = await rodar("(document.querySelector('#auditRows .audit-cupons .audit-herois-titulo') || {}).textContent || ''");
  checar('ficha diz o que já está resolvido e o que ainda falta', /7\/10 resgatados/.test(tituloCupons) && /2 já usado/.test(tituloCupons) && /faltam 1/.test(tituloCupons), tituloCupons);
  const tituloSeloCupons = await rodar("(() => { const b = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /ThiagoSantos503/.test(r.textContent)); return b ? (b.querySelector('.audit-cupom-tag') || {}).title || '' : ''; })()");
  checar('pendência do selo é só o que o jogo ainda não respondeu', /Faltam: BEMVINDOVLAD/.test(tituloSeloCupons) && !/ISATEAMO/.test(tituloSeloCupons) && !/BETA3K/.test(tituloSeloCupons), tituloSeloCupons);

  const rodape = await rodar("(document.querySelector('#auditRows .audit-itens-rodape') || {}).textContent || ''");
  checar('rodapé diz o tamanho do inventário', /24/.test(rodape), rodape);

  /* ---- play / parar por conta ---- */

  await rodar("(()=>{const b=document.getElementById('auditSearch');b.value='';b.dispatchEvent(new Event('input'));return true})()");
  const ordemDoLogin = await rodar(`(() => {
    const pane = window.__viGrade.panePorId(1);
    const webview = pane._webview;
    const ordem = [];
    const getURL = webview.getURL;
    const reloadIgnoringCache = webview.reloadIgnoringCache;
    const webviewPronta = window.__viAudit.webviewPronta;
    const hardFeito = pane._hardFeito;
    try {
      pane._hardFeito = false;
      webview.getURL = () => 'https://valoridle.com.br/';
      webview.reloadIgnoringCache = () => ordem.push('reload');
      window.__viAudit.webviewPronta = () => ordem.push('login');
      for (const evento of ['dom-ready', 'did-finish-load', 'dom-ready', 'did-finish-load']) {
        webview.dispatchEvent(new Event(evento));
      }
      return ordem;
    } finally {
      pane._hardFeito = hardFeito;
      webview.getURL = getURL;
      webview.reloadIgnoringCache = reloadIgnoringCache;
      window.__viAudit.webviewPronta = webviewPronta;
    }
  })()`);
  checar('login é injetado uma vez, depois do reload inicial', JSON.stringify(ordemDoLogin) === '["reload","login"]', JSON.stringify(ordemDoLogin));

  // a grade do launcher é substituída por uma de mentira: aqui só interessa o painel falando com ela
  await rodar(`(() => {
    window.__fichaFalsa = {
      atualizadoEm: Date.now(),
      uid: 'UID_PARCIAL',
      email: 'parcial@buslink24.com',
      nick: 'ContaParcial',
      status: 'boa',
      contagens: { fonte: 'perfil do jogo', miticos: { itens: 4, herois: 1, total: 5 }, supremos: { itens: 2, herois: 1, total: 3 } },
      herois: [{ id: 47, nome: 'Naja', r: 6, raridade: 'Supremo', poder: '2,1K', poderNumero: 2100, potencial: 96, potencialFaixa: 'Perfeito' }],
      itens: [{ id: 7, nome: 'Anel de Safira +9', r: 6, raridade: 'Supremo', slot: 'Acessório', refino: 9, linhas: [{ valor: '+700', texto: '+700 Ataque' }], fonte: 'tooltip do jogo' }],
      itensInventario: 31,
    };
    window.__panesFalsos = {};
    window.__fechadas = [];
    window.__viGrade = {
      criarAba: async () => 7,
      fecharAba: async (id) => { window.__fechadas.push(id); return true; },
      contasAbertas: () => [1, 2],
      panePorId: (id) => (window.__panesFalsos[id] = window.__panesFalsos[id] || {
        dataset: { account: String(id) },
        _urlInput: { value: '' },
        _showWebview() {},
        _webview: { src: '', executeJavaScript: async () => window.__fichaFalsa },
      }),
      webviewDaConta: () => ({ executeJavaScript: async () => window.__fichaFalsa }),
    };
    return true;
  })()`);

  const tentar = async (codigo) => {
    try {
      return await rodar(codigo);
    } catch (err) {
      return 'ERRO: ' + err.message;
    }
  };
  const cliquePlay = await tentar("(()=>{const b=[...document.querySelectorAll('#auditRows tr.audit-row')].find(r=>/ContaParcial/.test(r.textContent));if(!b)return 'linha não encontrada';const p=b.querySelector('.audit-act.play');if(!p)return 'botão play não encontrado';p.click();return 'clicou';})()");
  checar('botão play encontrado na linha', cliquePlay === 'clicou', cliquePlay);
  await rodar('new Promise(r => setTimeout(r, 500))');
  const configDepoisDoPlay = JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8'));
  checar('play marca a aba usada pela conta', configDepoisDoPlay.contasEmUso && configDepoisDoPlay.contasEmUso['1'] && configDepoisDoPlay.contasEmUso['1'].uid === 'UID_PARCIAL', JSON.stringify(configDepoisDoPlay.contasEmUso));
  checar('play manda a aba para o jogo', (await rodar("window.__panesFalsos['1']._webview.src")) === 'https://valoridle.com.br/');
  checar('play preenche o login na aba', (await rodar("JSON.stringify(window.__panesFalsos['1']._pendingLogin || null)")) === JSON.stringify({ email: 'parcial@buslink24.com', pw: 'senhaQuatro' }));
  checar('play volta para a grade', (await rodar("document.body.dataset.view")) === 'grid');

  const loginDoPlay = await rodar(`(() => {
    const pane = window.__panesFalsos[1];
    const webview = pane._webview;
    const executeJavaScript = webview.executeJavaScript;
    let codigo;
    try {
      webview.closest = () => pane;
      webview.executeJavaScript = async (script) => { codigo = script; };
      webview.getURL = () => 'about:blank';
      window.__viAudit.webviewPronta(webview);
      webview.getURL = () => 'https://valoridle.com.br.exemplo.invalid/';
      window.__viAudit.webviewPronta(webview);
      const aguardou = !codigo && Boolean(pane._pendingLogin);
      webview.getURL = () => webview.src;
      window.__viAudit.webviewPronta(webview);
      return { aguardou, codigo };
    } finally {
      webview.executeJavaScript = executeJavaScript;
    }
  })()`);
  checar('play preserva o login pendente até carregar o domínio do jogo', loginDoPlay.aguardou);

  const enviouUmaVez = loginDoPlay.codigo && await rodar(`(() => {
    const tela = document.createElement('div');
    tela.style.cssText = 'position:absolute;left:-9999px;top:0'; // visível para o login (que só usa formulário visível), fora da tela
    document.body.append(tela);
    try {
      // tela-título do lançamento: o formulário já está no DOM; o login só sai com o jogo em modo firebase
      tela.innerHTML = '<div id="title"><form data-f="login"><input name="email"><input name="pw"><button type="submit">ENTRAR</button></form></div>';
      const lidas = [];
      tela.addEventListener('submit', (evento) => {
        evento.preventDefault();
        const dados = new FormData(evento.target);
        lidas.push(dados.get('email') === 'parcial@buslink24.com' && dados.get('pw') === 'senhaQuatro');
      });
      const tarefas = [];
      const doc = { getElementById: (id) => tela.querySelector('#' + id), querySelector: (s) => tela.querySelector(s), querySelectorAll: (s) => tela.querySelectorAll(s) };
      const win = { __VI: { ACCT: () => ({ mode: 'firebase', user: null }) } };
      ((window, document, location, setTimeout) => {
        ${loginDoPlay.codigo}
      })(win, doc, { origin: 'https://valoridle.com.br' }, (tarefa) => tarefas.push(tarefa));
      tarefas.shift()?.(); // jogo pronto: preenche e envia o formulário
      return lidas.length === 1 && lidas[0];
    } finally {
      tela.remove();
    }
  })()`);
  checar('play abre o formulário e envia o login automaticamente', enviouUmaVez);

  await rodar("document.getElementById('btnAudit').click()");
  await rodar('new Promise(r => setTimeout(r, 400))');
  const linhaRodando = await rodar("(()=>{const b=[...document.querySelectorAll('#auditRows tr.audit-row')].find(r=>/ContaParcial/.test(r.textContent));return {aba: (b.querySelector('.audit-aba')||{}).textContent||'', rodando: b.classList.contains('is-rodando'), temParar: !!b.querySelector('.audit-act.parar'), temPlay: !!b.querySelector('.audit-act.play')};})()");
  checar('linha mostra a aba e o botão Parar', linhaRodando.rodando && linhaRodando.temParar && !linhaRodando.temPlay && /aba 1/.test(linhaRodando.aba), JSON.stringify(linhaRodando));

  await rodar("(()=>{const b=[...document.querySelectorAll('#auditRows tr.audit-row')].find(r=>/ContaParcial/.test(r.textContent));b.querySelector('.audit-act.parar').click();return true})()");
  await rodar('new Promise(r => setTimeout(r, 900))');
  checar('parar fecha a aba da conta', (await rodar('JSON.stringify(window.__fechadas)')) === '[1]');
  const depoisDeParar = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8'));
  const registroAmanda = depoisDeParar.registros.find((r) => r.uid === 'UID_PARCIAL');
  checar('parar audita antes de fechar (itens gravados)', !!registroAmanda && Array.isArray(registroAmanda.itens) && registroAmanda.itens.some((i) => i.nome === 'Anel de Safira +9'), JSON.stringify((registroAmanda || {}).itens));
  checar('parar atualiza as contagens da conta', registroAmanda && registroAmanda.contagens && registroAmanda.contagens.supremos.total === 3, JSON.stringify((registroAmanda || {}).contagens));
  checar('parar libera a aba no config', !(JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8')).contasEmUso || {})['1']);
  const linhaDepoisDeParar = await rodar("(()=>{const b=[...document.querySelectorAll('#auditRows tr.audit-row')].find(r=>/ContaParcial/.test(r.textContent));return {rodando: b.classList.contains('is-rodando'), temPlay: !!b.querySelector('.audit-act.play')};})()");
  checar('linha volta ao estado normal depois de parar', !linhaDepoisDeParar.rodando && linhaDepoisDeParar.temPlay, JSON.stringify(linhaDepoisDeParar));

  if (errosDoRenderer.length) console.log('console do renderer:', errosDoRenderer.slice(0, 6).join(' || '));

  /* ---- filtros de "quem auditar" e seleção ---- */

  await rodar("(()=>{const b=document.getElementById('auditSearch');b.value='';b.dispatchEvent(new Event('input'));return true})()");
  const filtrarPor = async (valor) => {
    await rodar(`(()=>{const s=document.getElementById('auditDados');s.value=${JSON.stringify(valor)};s.dispatchEvent(new Event('change'));return true})()`);
    await rodar('new Promise(r => setTimeout(r, 60))');
    return rodar("document.querySelectorAll('#auditRows tr.audit-row').length");
  };
  const marcarTodasListadas = async () => {
    await rodar("(()=>{const c=document.getElementById('auditSelTodas');c.checked=true;c.dispatchEvent(new Event('change'));return true})()");
    await rodar('new Promise(r => setTimeout(r, 60))');
    return rodar("document.getElementById('auditSelInfo').textContent");
  };

  const totalSemFiltro = await filtrarPor('todos');
  const semItens = await filtrarPor('sem-itens');
  const nicksSemItens = await rodar("[...document.querySelectorAll('#auditRows tr.audit-row .audit-cell-conta b')].map(b => b.textContent)");
  const nunca = await filtrarPor('nunca');
  const semUid = await filtrarPor('sem-uid');
  checar(
    'filtro "ainda sem itens lidos" tira quem já tem itens',
    semItens > 0 && semItens < totalSemFiltro && !nicksSemItens.includes('ThiagoSantos503'),
    `todos=${totalSemFiltro} sem-itens=${semItens} -> ${nicksSemItens.join(',')}`,
  );
  checar('filtro "nunca auditadas" pega só quem não tem veredito', nunca === 2, 'nunca=' + nunca);
  checar('filtro "sem uid" pega a criação não confirmada', semUid === 1, 'sem-uid=' + semUid);


  // volta para o filtro das "sem itens": o contador de cada filtro foi lido acima
  await filtrarPor('sem-itens');
  const infoUma = await marcarTodasListadas();
  checar('selecionar todas marca exatamente o que está filtrado', infoUma.startsWith(semItens + ' selecionada'), `listadas=${semItens} info=${infoUma}`);

  await filtrarPor('nunca');
  const infoSoma = await marcarTodasListadas();
  const totalSelecionado = semItens + nunca;
  checar('seleção soma através de filtros diferentes', infoSoma.startsWith(totalSelecionado + ' selecionada'), `esperado=${totalSelecionado} info=${infoSoma}`);
  const rotuloBotao = await rodar("document.getElementById('btnAuditAuditar').textContent");
  checar('o botão mostra quantas vão ser auditadas', rotuloBotao.includes('Auditar ' + totalSelecionado), rotuloBotao);

  await rodar("document.getElementById('btnAuditLimparSel').click()");
  await rodar('new Promise(r => setTimeout(r, 60))');
  checar('limpar seleção zera tudo', /nenhuma selecionada/.test(await rodar("document.getElementById('auditSelInfo').textContent")));

  /* ---- auditar em massa ---- */

  const mapaUid = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros.reduce((acc, r) => {
    if (r.email) acc[r.email.toLowerCase()] = r.uid || '';
    return acc;
  }, {});
  // auditoria em massa é só ler heróis e itens: a coleta de correio/baús vem desmarcada
  checar('"auditar já pegando correio" vem desmarcado', (await rodar("document.getElementById('auditComCorreio').checked")) === false);
  await rodar("document.getElementById('auditComCorreio').checked = true"); // o resto da suíte exercita o caminho com coleta
  await rodar('window.__viLeituraEstavelMs = 60');                       // releituras até o save estabilizar, rápidas no teste
  await rodar(`(() => {
    window.__uidPorEmail = ${JSON.stringify(mapaUid)};
    window.__fechadas = [];
    window.__novasAbas = [];
    window.__proximaAba = 9;
    window.__emAndamento = 0;
    window.__maxParalelo = 0;
    window.__fichaPara = (uid, email) => ({
      atualizadoEm: Date.now(),
      uid,
      email,
      // sem nick: o auditor real devolve o nome da própria conta
      status: 'boa',
      contagens: { fonte: 'perfil do jogo', miticos: { itens: 5, herois: 2, total: 7 }, supremos: { itens: 1, herois: 1, total: 2 } },
      herois: [{ id: 99, nome: 'Zephyr', r: 6, raridade: 'Supremo', poder: '3,3K', poderNumero: 3300, potencial: 98, potencialFaixa: 'Perfeito' }],
      itens: [{ id: 55, nome: 'Elmo do Bastião +4', r: 6, raridade: 'Supremo', slot: 'Capacete', refino: 4, linhas: [{ valor: '+555', texto: '+555 Defesa' }], fonte: 'tooltip do jogo' }],
      itensInventario: 42,
    });
    // grade de mentira: cada aba "loga" na conta que o painel mandou e responde à auditoria
    window.__viGrade = {
      criarAba: async () => { const id = window.__proximaAba++; window.__novasAbas.push(id); return id; },
      fecharAba: async (id) => { window.__fechadas.push(id); return true; },
      contasAbertas: () => [1, 2],
      panePorId: (id) => {
        // o login vale por ABA, não por objeto de painel: o launcher cria um objeto
        // novo a cada consulta e o "jogo" precisa continuar logado na mesma aba
        window.__loginPorAba = window.__loginPorAba || {};
        const chaveAba = 'aba' + id;
        const pane = { dataset: { account: String(id) }, _urlInput: { value: '' }, _showWebview() {} };
        pane._webview = {
          _src: '',
          get src() { return this._src; },
          // navegar de verdade: about:blank sai da página e o clearAccount do painel apaga a sessão da
          // aba; carregar o jogo dispara o dom-ready, que é quando o painel injeta o login pendente
          set src(url) {
            this._src = url;
            if (url === 'about:blank') {
              delete window.__loginPorAba[chaveAba];
              window.__zeradas = (window.__zeradas || []).concat([id]);
            } else if (/valoridle/.test(url)) {
              setTimeout(() => {
                const p = pane._pendingLogin;
                pane._pendingLogin = null;
                if (p && p.email) window.__loginPorAba[chaveAba] = String(p.email).toLowerCase();
              }, 300);
            }
          },
          getURL: () => 'https://valoridle.com.br/',
          executeJavaScript: async (codigo) => {
            const c = String(codigo);
            const login = window.__loginPorAba[chaveAba] || '';
            window.__codigosRecebidos = (window.__codigosRecebidos || []).concat([c.slice(0, 70)]);
            const acharEmail = /const ALVO = "([^"]*)"/.exec(c);
            if (acharEmail) window.__loginPorAba[chaveAba] = acharEmail[1].toLowerCase();   // script de login do jogo
            // o auditor real responde a sessão com um objeto {uid, token}
            // conta barrada pela rede: o jogo mostra a parede e NÃO loga (nem tem save)
            const limitada = (window.__limitadas || []).includes(login);
            if (c.includes('__viAuditor.limiteDeRede')) {
              return limitada ? 'limite de rede: LIMITE DE CONTAS NESTA REDE — Esta rede já tem 4 contas do VALOR IDLE.' : '';
            }
            if (c.includes('__viAuditor.sessao')) return limitada ? null : (login ? { uid: window.__uidPorEmail[login] || '', token: true, quantosSaves: 1 } : null);
            if (c.includes('ACCT().user.uid')) return limitada ? { uid: '' } : { uid: window.__uidPorEmail[login] || '' };
            if (c.includes('resgatarCuponsAgora')) {
              // a lista sai do próprio código que o painel mandou
              const lista = JSON.parse(c.slice(c.indexOf('['), c.lastIndexOf(']') + 1));
              const cupons = {};
              lista.forEach((codigo) => { cupons[codigo] = { r: 'ok', em: Date.now() }; });
              // sem nick no retorno: o auditor real devolve o nome da própria conta,
              // e aqui o teste confere que o nick guardado não é sobrescrito
              return { uid: window.__uidPorEmail[login] || '', email: login, cupons: cupons, cuponsEm: Date.now(), atualizadoEm: Date.now(), tentadosAgora: 3, cuponsNovos: 3 };
            }
            if (c.includes('__viAuditor.estado')) return { log: ['save lido: 42 herói(s)', 'cupom BETA3K: invalido (Código inválido.)'] };
            // o painel pede para a aba largar o que está fazendo (botão "Parar fila")
            if (c.includes('pararColeta = true')) {
              window.__paradasRecebidas = (window.__paradasRecebidas || 0) + 1;
              window.__parou = true;
              return true;
            }
            if (c.includes('cuidarDaConta')) {
              // o auditor real mexe na tela; aqui ele conta o que teria feito
              window.__coletas = (window.__coletas || []).concat([login]);
              const pedido = c.slice(c.indexOf('{'), c.lastIndexOf('}') + 1);
              const opcoes = JSON.parse(pedido);
              const retorno = {
                fonte: 'correio + baús',
                fase: 'concluído',
                erro: null,
                correio: { cartas: 14, pendentes: 0, pegas: 14, resumo: ['Login diário: dia 1', 'Obrigado por seguir no X!'], aviso: '14 cartas abertas. Os prêmios já estão na sua conta.' },
                baus: { abertos: 7, levas: 3, restantes: 2, herois: 2, raridades: { 'MÍTICO': 1, 'LENDÁRIO': 1, 'COMUM': 5 }, nomes: ['RagaMíticoHerói · DPS'], aviso: '', parou: '' },
                cupons: null,
                cuponsEm: 0,
                em: Date.now(),
                resumo: '14 carta(s) · 7 baú(s)',
                pediuCupons: opcoes.cupons ? opcoes.cupons.length : 0,
              };
              if (opcoes.cupons && opcoes.cupons.length) {
                const cupons = {};
                opcoes.cupons.forEach((codigo) => { cupons[codigo] = { r: 'ok', em: Date.now() }; });
                retorno.cupons = cupons;
                retorno.cuponsEm = Date.now();
                retorno.cuponsNovos = opcoes.cupons.length;
              }
              // a coleta demora (o jogo responde devagar): __demora controla isso no teste
              const passos = Math.max(1, Math.ceil((window.__demora || 500) / 200));
              for (let i = 0; i < passos; i++) {
                await new Promise((r) => setTimeout(r, 200));
                if (window.__parou) { retorno.parou = 'pedido do painel'; retorno.fase = 'parado'; break; }
              }
              return retorno;
            }
            if (c.includes('auditarAgora')) {
              if (limitada) return { erro: 'limite de rede: LIMITE DE CONTAS NESTA REDE — Esta rede já tem 4 contas do VALOR IDLE.', limiteRede: true, status: 'limite de rede' };
              if (window.__saveAtrasado && login.includes('marina')) {
                window.__saveAtrasado = false;
                return { erro: 'sem save nesta aba (conta não está logada aqui)', codigo: 'sem-save' };
              }
              if (login.includes('vindadaaba') && window.__falharDeProposito) return { erro: 'leitura do save falhou: teste de falha proposital' };
              window.__emAndamento += 1;                                   // mede quantas abas leem ao mesmo tempo
              window.__maxParalelo = Math.max(window.__maxParalelo, window.__emAndamento);
              await new Promise((r) => setTimeout(r, 700));
              window.__emAndamento -= 1;
              // logo depois do login o jogo ainda está trazendo a conta do servidor: a 1ª leitura vem pela metade
              window.__leiturasPorConta = window.__leiturasPorConta || {};
              const n = (window.__leiturasPorConta[login] = (window.__leiturasPorConta[login] || 0) + 1);
              const ficha = window.__fichaPara(window.__uidPorEmail[login] || '', login);
              return n === 1 ? { ...ficha, herois: [], itens: [], itensInventario: 3 } : ficha;
            }
            return null;
          },
        };
        return pane;
      },
      webviewDaConta: (id) => window.__viGrade.panePorId(id)._webview,
    };
    return true;
  })()`);

  await filtrarPor('sem-itens');
  const antesDosFila = await marcarTodasListadas();
  checar('preparo da fila: contas marcadas', antesDosFila.startsWith(semItens + ' selecionada'), antesDosFila);

  await rodar("document.getElementById('btnAuditAuditar').click()");
  await rodar("new Promise(r => { const t0 = Date.now(); (function v() { if (!window.__painelDebug().fila || Date.now() - t0 > 45000) return setTimeout(r, 400); setTimeout(v, 200); })(); })"); // espera a fila acabar
  const espião = await rodar("JSON.stringify(window.__painelDebug ? window.__painelDebug() : null)");
  console.log('depois da fila:', espião);
  console.log('mapa email→uid:', await rodar("JSON.stringify(window.__uidPorEmail)").then((s) => s));
  console.log('registros da fila:', JSON.stringify(JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros.map((r) => [r.nick, r.email, r.uid])));
  const statusFila = await rodar("document.getElementById('auditFilaStatus').textContent");
  checar('fila termina e informa o resultado', new RegExp('fila: ' + semItens + '/' + semItens + ' auditada').test(statusFila), statusFila);
  const fechadas = JSON.parse(await rodar('JSON.stringify(window.__fechadas)'));
  checar('fila fecha a aba de cada conta auditada', fechadas.length === semItens, JSON.stringify(fechadas));
  checar('fila limpa a seleção das contas já feitas', /nenhuma selecionada/.test(await rodar("document.getElementById('auditSelInfo').textContent")));
  // a aba reaproveitada guardava a conta anterior e a fila lia a mesma conta de novo
  const zeradas = JSON.parse(await rodar('JSON.stringify(window.__zeradas || [])'));
  checar('cada conta entra numa aba zerada (sem a sessão da anterior)', zeradas.length >= semItens, JSON.stringify(zeradas));

  const salvoDepoisDaFila = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros;
  const reauditadas = salvoDepoisDaFila.filter((r) => r.itensInventario === 42);
  checar('fila grava os itens lidos de cada conta', reauditadas.length === semItens, 'reauditadas=' + reauditadas.length);
  checar('fila atualiza heróis e contagens', reauditadas.length > 0 && reauditadas.every((r) => (r.herois || []).some((h) => h.nome === 'Zephyr') && r.contagens.supremos.total === 2), JSON.stringify(reauditadas.map((r) => [r.nick, (r.herois || []).length])));
  checar('fila libera as abas usadas', !(JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8')).contasEmUso || {})['1']);


  /* ---- abas ao mesmo tempo (paralelo, sem limite) ---- */

  await filtrarPor('todos');
  const tresMarcadas = await rodar("(()=>{const c=[...document.querySelectorAll('#auditRows .audit-sel')].slice(0,3);c.forEach(x=>{x.checked=true;x.dispatchEvent(new Event('change'));});return c.length})()");
  checar('preparo do paralelo: 3 contas marcadas na mão', tresMarcadas === 3, 'marcadas=' + tresMarcadas);
  await rodar("(()=>{const p=document.getElementById('auditParalelas');p.value='2';p.dispatchEvent(new Event('change'));return true})()");
  checar('o campo aceita o valor sem limite', (await rodar("document.getElementById('auditParalelas').value")) === '2' && (await rodar("document.getElementById('auditParalelas').max")) === '', 'sem atributo max');

  const fechadasAntes = JSON.parse(await rodar('JSON.stringify(window.__fechadas)')).length;
  const criadasAntes = await rodar('window.__novasAbas.length');
  await rodar("document.getElementById('btnAuditAuditar').click()");
  await rodar('new Promise(r => setTimeout(r, 400))');
  const statusDurante = await rodar("document.getElementById('auditFilaStatus').textContent");
  checar('status ao vivo diz quantas estão em paralelo', /\(2 em paralelo\)/.test(statusDurante), statusDurante);

  await rodar("new Promise(r => { const t0 = Date.now(); (function v() { if (!window.__painelDebug().fila || Date.now() - t0 > 45000) return setTimeout(r, 400); setTimeout(v, 200); })(); })"); // espera a fila acabar
  const maxParalelo = await rodar('window.__maxParalelo || 0');
  checar('abre exatamente o número de abas pedido ao mesmo tempo', maxParalelo === 2, 'máximo simultâneo=' + maxParalelo);
  const statusFim = await rodar("document.getElementById('auditFilaStatus').textContent");
  checar('fila paralela dá conta de todas as contas', /fila: 3\/3 auditada/.test(statusFim) && /2 abas ao mesmo tempo/.test(statusFim), statusFim);
  const novasAbas = JSON.parse(await rodar('JSON.stringify(window.__novasAbas)'));
  checar('cria aba nova quando as livres acabam (sem repetir id)', novasAbas.length > criadasAntes && new Set(novasAbas).size === novasAbas.length, JSON.stringify(novasAbas));
  const fechadasDepois = JSON.parse(await rodar('JSON.stringify(window.__fechadas)'));
  checar('fecha a aba de cada conta do lote paralelo', fechadasDepois.length === fechadasAntes + 3, JSON.stringify(fechadasDepois));


  /* ---- rodada de cupons em contas antigas ---- */

  await filtrarPor('todos');
  const semCupons = await rodar("JSON.stringify([...document.querySelectorAll('#auditRows tr.audit-row .audit-cell-conta b')].map((b) => b.textContent))");
  await filtrarPor('sem-cupons');
  const nicksSemCupons = JSON.parse(await rodar("JSON.stringify([...document.querySelectorAll('#auditRows tr.audit-row .audit-cell-conta b')].map((b) => b.textContent))"));
  checar('filtro "faltam cupons" deixa de fora quem já resgatou tudo', nicksSemCupons.includes('ThiagoSantos503') && !nicksSemCupons.includes('JoseRibeiro495'), `sem-cupons=${nicksSemCupons.join(',')} (todas: ${semCupons})`);

  await filtrarPor('todos');
  await rodar("(() => { ['ThiagoSantos503', 'JoseRibeiro495'].forEach((nick) => { const b = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => new RegExp(nick).test(r.textContent)); if (b) { const c = b.querySelector('.audit-sel'); c.checked = true; c.dispatchEvent(new Event('change')); } }); return true; })()");
  const fechadasAntesCupom = JSON.parse(await rodar('JSON.stringify(window.__fechadas)')).length;
  await rodar("document.getElementById('btnAuditCupons').click()");
  await rodar('new Promise(r => setTimeout(r, 400))');
  const statusCupons = await rodar("document.getElementById('auditFilaStatus').textContent");
  checar('fila de cupons avisa que está resgatando', /resgatando \d+\/2/.test(statusCupons), statusCupons);
  await rodar("new Promise(r => { const t0 = Date.now(); (function v() { if (!window.__painelDebug().fila || Date.now() - t0 > 45000) return setTimeout(r, 400); setTimeout(v, 200); })(); })"); // espera a fila acabar
  const statusFimCupons = await rodar("document.getElementById('auditFilaStatus').textContent");
  checar('fila de cupons termina e informa', /fila: 2\/2 com cupons rodados/.test(statusFimCupons), statusFimCupons);
  checar('fila de cupons fecha a aba de cada conta', JSON.parse(await rodar('JSON.stringify(window.__fechadas)')).length === fechadasAntesCupom + 2);

  const arquivoCupons = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros;
  const thiagoSalvo = arquivoCupons.find((r) => r.uid === 'UID_THIAGO');
  const cuponsThiago = (thiagoSalvo || {}).cupons || {};
  checar('rodada grava os cupons resgatados na conta antiga', Object.keys(cuponsThiago).length === 10 && Object.values(cuponsThiago).every((c) => c.r === 'ok'), JSON.stringify(cuponsThiago));
  checar('rodada mantém o resto da ficha da conta', !!thiagoSalvo && Array.isArray(thiagoSalvo.itens) && thiagoSalvo.itens.length > 0, JSON.stringify((thiagoSalvo || {}).itens));
  checar('rodada de cupons não mexe no nick da conta', !!thiagoSalvo && thiagoSalvo.nick === 'ThiagoSantos503', (thiagoSalvo || {}).nick);
  const seloDepois = await rodar("(() => { const b = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /ThiagoSantos503/.test(r.textContent)); return b ? (b.querySelector('.audit-cupom-tag') || {}).className + '|' + (b.querySelector('.audit-cupom-tag') || {}).textContent : ''; })()");
  checar('selo da linha passa a 10/10 depois da rodada', /is-completo\|🎟 10\/10/.test(seloDepois), seloDepois);


  /* ---- correio e baús: sem prova de sessão ativa, falha sem tocar o jogo ---- */
  await filtrarPor('todos');
  await rodar("document.getElementById('btnAuditLimparSel').click()");
  checar('ação correio e baús desabilitada sem seleção', await rodar("document.getElementById('btnAuditCorreioBaus').disabled"));
  await rodar("(() => { const r = [...document.querySelectorAll('#auditRows tr.audit-row')].find(r => /ThiagoSantos503/.test(r.textContent)); const c = r.querySelector('.audit-sel'); c.checked = true; c.dispatchEvent(new Event('change')); })()");
  const chamadasAntes = await rodar('(window.__codigosRecebidos || []).length');
  await rodar("document.getElementById('btnAuditCorreioBaus').click()");
  await rodar("new Promise(r => { const t0 = Date.now(); (function v() { if (!window.__painelDebug().fila || Date.now() - t0 > 45000) return setTimeout(r, 400); setTimeout(v, 200); })(); })"); // espera a fila acabar
  const rodadaCorreio = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-historico.json'), 'utf8')).execucoes[0];
  checar('correio e baús roda na conta selecionada', rodadaCorreio.tipo === 'correio_baus' && rodadaCorreio.ok === 1 && rodadaCorreio.falhas === 0, JSON.stringify([rodadaCorreio.tipo, rodadaCorreio.ok, rodadaCorreio.falhas]));
  checar('a coleta manda o script para a aba da conta', (await rodar('(window.__codigosRecebidos || []).length')) > chamadasAntes, String(await rodar('(window.__codigosRecebidos || []).length')) + ' > ' + chamadasAntes);
  checar('o histórico conta as cartas e os baús da conta', /carta\(s\)/.test(rodadaCorreio.contas[0].resultado) && /ba[úu]\(s\) aberto\(s\)/.test(rodadaCorreio.contas[0].resultado), rodadaCorreio.contas[0].resultado);
  await rodar("document.getElementById('btnAuditLimparSel').click()");

  /* ---- histórico das rodadas ---- */

  const historico = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-historico.json'), 'utf8')).execucoes;
  const rodadaAuditoria = historico.find((e) => e.tipo === 'auditar');
  checar('histórico guarda a rodada de auditoria', !!rodadaAuditoria, JSON.stringify(historico.map((e) => [e.tipo, e.total, e.ok, e.falhas])));
  checar('histórico diz quantas contas foram auditadas', rodadaAuditoria.ok + rodadaAuditoria.falhas > 0, JSON.stringify({ ok: rodadaAuditoria.ok, falhas: rodadaAuditoria.falhas }));
  checar('histórico guarda o tempo de cada conta e o total', rodadaAuditoria.duracao > 0 && rodadaAuditoria.contas.every((c) => c.duracao >= 0) && rodadaAuditoria.contas.some((c) => c.duracao > 0), JSON.stringify(rodadaAuditoria.contas.map((c) => [c.nick, c.duracao])));
  checar('histórico guarda o que a conta tinha', rodadaAuditoria.contas.some((c) => c.ok && c.achou && c.achou.supremos != null && typeof c.resultado === 'string'), JSON.stringify(rodadaAuditoria.contas.slice(0, 2)));
  checar('histórico marca em andamento e fecha no fim', rodadaAuditoria.emAndamento === false && rodadaAuditoria.fim > rodadaAuditoria.inicio, JSON.stringify([rodadaAuditoria.emAndamento, rodadaAuditoria.fim - rodadaAuditoria.inicio]));
  checar('histórico guarda quando aconteceu', /T/.test(rodadaAuditoria.quando), rodadaAuditoria.quando);

  // agora uma conta que falha, para o motivo e os logs ficarem registrados
  await rodar("window.__falharDeProposito = true");
  await filtrarPor('todos');
  await rodar("(() => { const s = document.getElementById('auditSearch'); s.value = ''; s.dispatchEvent(new Event('input')); return true; })()");
  await rodar('new Promise(r => setTimeout(r, 80))');
  const marcouQuebrada = await rodar("(() => { const b = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /VindaDaAba/.test(r.textContent)); if (!b) return false; const c = b.querySelector('.audit-sel'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()");
  checar('preparo da rodada com falha: conta marcada', marcouQuebrada === true, String(marcouQuebrada));
  const fechadasAntesDaFalha = JSON.parse(await rodar('JSON.stringify(window.__fechadas)')).length;
  await rodar("document.getElementById('btnAuditAuditar').click()");
  await rodar("new Promise(r => { const t0 = Date.now(); (function v() { if (!window.__painelDebug().fila || Date.now() - t0 > 45000) return setTimeout(r, 400); setTimeout(v, 200); })(); })"); // espera a fila acabar
  checar('a aba da conta que falhou também fecha', JSON.parse(await rodar('JSON.stringify(window.__fechadas)')).length === fechadasAntesDaFalha + 1);
  const historico2 = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-historico.json'), 'utf8')).execucoes;
  const rodadaFalha = historico2.find((e) => e.falhas > 0);
  checar('histórico registra a rodada com falha', !!rodadaFalha, JSON.stringify(historico2.map((e) => [e.total, e.ok, e.falhas])));
  const contaQuebrada = rodadaFalha && rodadaFalha.contas.find((c) => !c.ok);
  checar('histórico guarda o motivo da falha', contaQuebrada && /teste de falha proposital/.test(contaQuebrada.erro || ''), JSON.stringify(contaQuebrada && contaQuebrada.erro));
  checar('histórico guarda em que fase parou', contaQuebrada && contaQuebrada.fase === 'lendo', JSON.stringify(contaQuebrada && contaQuebrada.fase));
  checar('histórico guarda os logs da aba para investigar', contaQuebrada && contaQuebrada.log.some((l) => /save lido/.test(l)), JSON.stringify(contaQuebrada && contaQuebrada.log));

  await rodar("document.getElementById('btnAuditHistorico').click()");
  await rodar('new Promise(r => setTimeout(r, 500))');
  checar('histórico aparece no painel', !(await rodar("document.getElementById('auditHistorico').hidden")) && (await rodar("document.querySelectorAll('#histLista .audit-hist-card').length")) > 0, await rodar("document.querySelectorAll('#histLista .audit-hist-card').length"));
  await rodar("document.querySelector('#histLista .audit-hist-cabec').click()");
  await rodar('new Promise(r => setTimeout(r, 300))');
  const linhaComFalha = await rodar("JSON.stringify({contas: document.querySelectorAll('#histLista .audit-hist-conta').length, comFalha: document.querySelectorAll('#histLista .audit-hist-conta.is-falha').length, logs: document.querySelectorAll('#histLista .audit-hist-log').length, copiar: document.querySelectorAll('#histLista .audit-hist-detalhe').length})");
  checar('histórico aberto mostra conta, falha e logs', JSON.parse(linhaComFalha).comFalha > 0 && JSON.parse(linhaComFalha).logs > 0, linhaComFalha);

  /* ---- correio e baús ---- */

  // desta parte em diante o jogo de mentira não falha de propósito e a fila vai de uma em uma
  await rodar("window.__falharDeProposito = false");
  await rodar("document.getElementById('auditParalelas').value = '1'");
  // o mapa e-mail→uid do jogo de mentira foi montado no começo do teste; atualiza com o que a loja tem agora
  // contas que a loja conhece sem uid também precisam "logar" no jogo de mentira
  const mapaDeUidAgora = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros
    .reduce((acc, r) => { if (r.email) acc[r.email.toLowerCase()] = r.uid || ('UID_' + String(r.email).slice(0, 6).toUpperCase()); return acc; }, {});
  await rodar('window.__uidPorEmail = ' + JSON.stringify(mapaDeUidAgora));

  const escolherSo = async (nick) => {
    await rodar("document.getElementById('btnAuditLimparSel').click()");
    await rodar(`(() => { const s = document.getElementById('auditSearch'); s.value = ''; s.dispatchEvent(new Event('input')); return true; })()`);
    await rodar('new Promise(r => setTimeout(r, 80))');
    const marcou = await rodar(`(() => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /${nick}/.test(r.textContent)); if (!l) return false; const c = l.querySelector('.audit-sel'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()`);
    if (!marcou) throw new Error('não achei a linha de ' + nick);
    return marcou;
  };
  const esperarFila = async (limite = 60) => {
    for (let i = 0; i < limite; i++) {
      const rodando = await rodar("(window.__painelDebug ? window.__painelDebug().fila : null) !== null");
      if (!rodando) return await rodar("document.getElementById('auditFilaStatus').textContent");
      await rodar('new Promise(r => setTimeout(r, 500))');
    }
    return await rodar("document.getElementById('auditFilaStatus').textContent");
  };
  const falhasDaRodada = async () => await rodar("JSON.stringify((window.__painelDebug() || {}).falhas)");

  // com a opção desligada a auditoria não mexe na tela da conta
  await rodar("window.__coletas = []");
  await rodar("document.getElementById('auditComCorreio').checked = false");
  await filtrarPor('todos');
  // Já há um save da conta em outra aba, mas ela não está no mapa do launcher.
  await rodar("window.__loginPorAba.aba2 = 'jose.ribeiro.rfzr2mcu5t@buslink24.com'; window.__zeradas = []");
  const fechadasAntesReuso = await rodar('window.__fechadas.length');
  await escolherSo('JoseRibeiro');
  await rodar("document.getElementById('btnAuditAuditar').click()");
  const statusReuso = await esperarFila();
  const reuso = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-historico.json'), 'utf8')).execucoes[0].contas[0];
  checar('reusa a aba com o save da conta certa, sem novo login nem fechar',
    reuso && reuso.ok && reuso.aba === 2 && (await rodar('window.__zeradas.length')) === 0 &&
      (await rodar('window.__fechadas.length')) === fechadasAntesReuso, statusReuso);
  await rodar("window.__saveAtrasado = true");
  await escolherSo('MarinaSilva');
  await rodar("document.getElementById('btnAuditAuditar').click()");
  const statusSemColeta = await esperarFila();
  if (!/^fila: /.test(statusSemColeta)) console.log('fila não terminou:', statusSemColeta, await falhasDaRodada(), '| códigos:', await rodar("JSON.stringify((window.__codigosRecebidos || []).slice(-3))"));
  console.log('depuração OFF — status:', statusSemColeta, '| debug:', await rodar("JSON.stringify(window.__painelDebug())"), '| seleção:', await rodar("document.getElementById('auditSelInfo').textContent"));
  checar('a auditoria sem a opção termina sem falha', statusSemColeta.indexOf('fila: 1/1 auditada') === 0, statusSemColeta);
  checar('sem a opção, a auditoria não mexe no correio', (await rodar("JSON.stringify(window.__coletas)")) === '[]', await rodar("JSON.stringify(window.__coletas)"));
  checar('ao entrar em uma conta sem save, preserva a aba logada em outra conta', await rodar("Boolean(window.__loginPorAba.aba2?.includes('jose.ribeiro')) && !window.__zeradas.includes(2)"));
  await rodar("delete window.__loginPorAba.aba2");

  // com a opção ligada, a mesma auditoria já pega o correio e abre os baús
  await rodar("window.__coletas = []");
  await rodar("document.getElementById('auditComCorreio').checked = true");
  await escolherSo('MarinaSilva');
  await rodar("document.getElementById('btnAuditAuditar').click()");
  const statusComColeta = await esperarFila();
  console.log('ON:', statusComColeta, await falhasDaRodada(), '| códigos:', await rodar("JSON.stringify((window.__codigosRecebidos || []).slice(-4))"), '| mapa tem marina:', await rodar("JSON.stringify(Object.keys(window.__uidPorEmail || {}).filter((e) => /marina/.test(e)))"));
  console.log('depuração ON — status:', statusComColeta, '| debug:', await rodar("JSON.stringify(window.__painelDebug())"), '| seleção:', await rodar("document.getElementById('auditSelInfo').textContent"));
  checar('a auditoria com a opção também termina sem falha', statusComColeta.indexOf('fila: 1/1 auditada') === 0, statusComColeta);
  checar('com a opção, a auditoria chama a coleta na aba', /marina/i.test(await rodar("JSON.stringify(window.__coletas)")), await rodar("JSON.stringify(window.__coletas)"));

  const contasGravadas = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros;
  const contaMarina = contasGravadas.find((r) => /MarinaSilva/.test(r.nick || ''));
  checar('o registro guarda o que o correio rendeu', !!contaMarina && !!contaMarina.correio && contaMarina.correio.pegas === 14 && contaMarina.correio.cartas === 14, JSON.stringify(contaMarina && contaMarina.correio));
  checar('o registro guarda o que os baús renderam', !!contaMarina && !!contaMarina.baus && contaMarina.baus.abertos === 7 && contaMarina.baus.herois === 2, JSON.stringify(contaMarina && contaMarina.baus));
  checar('o registro guarda quando foi a coleta', !!contaMarina && contaMarina.correioBausEm > 0, String(contaMarina && contaMarina.correioBausEm));

  await rodar("(() => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /MarinaSilva/.test(r.textContent)); const jaTem = l && l.nextElementSibling && /audit-row-detail/.test(l.nextElementSibling.className); if (l && !jaTem) l.querySelector('.audit-btn-expand').click(); return true; })()");
  await rodar('new Promise(r => setTimeout(r, 400))');
  const fichaColeta = await rodar("(() => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /MarinaSilva/.test(r.textContent)); if (!l) return 'sem linha'; const prox = l.nextElementSibling; const detalhe = (prox && prox.querySelector ? prox.querySelector('.audit-detail') : null) || l.querySelector('.audit-detail'); return detalhe ? detalhe.textContent.replace(/\\s+/g, ' ').slice(0, 900) : 'sem ficha aberta'; })()");
  checar('a ficha mostra o correio e os baús', /Correio e baús/.test(fichaColeta) && /14 de 14 carta/.test(fichaColeta), fichaColeta);
  const seloColeta = await rodar("(() => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /MarinaSilva/.test(r.textContent)); const t = l && l.querySelector('.audit-coleta-tag'); return t ? t.textContent : ''; })()");
  checar('a linha ganha o selo da coleta', seloColeta.indexOf('📮 14/14 · 🎁 7') === 0, seloColeta);

  // rodada só de coleta (botão próprio): também resgata os cupons que faltam
  await rodar("window.__coletas = []");
  await escolherSo('ThiagoSantos');
  await rodar("document.getElementById('btnAuditCorreioBaus').click()");
  const statusColeta = await esperarFila();
  checar('a rodada de correio e baús termina', statusColeta.indexOf('fila: 1/1 com correio e baús concluídos') === 0, statusColeta);

  const historicoColeta = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-historico.json'), 'utf8')).execucoes.find((e) => e.tipo === 'correio_baus');
  checar('o histórico grava a rodada de coleta', !!historicoColeta && historicoColeta.total === 1 && historicoColeta.ok === 1, JSON.stringify(historicoColeta && [historicoColeta.tipo, historicoColeta.total, historicoColeta.ok]));
  checar('o histórico conta o que a coleta rendeu', !!historicoColeta && String((historicoColeta.contas[0] || {}).resultado || '').indexOf('14/14 carta(s)') >= 0, JSON.stringify((historicoColeta.contas[0] || {}).resultado));
  const botaoCsv = await rodar("(() => { const b = document.getElementById('btnAuditExportCsv'); return b ? 'tem' : 'sem'; })()");
  checar('o botão de CSV continua no painel', botaoCsv === 'tem', botaoCsv);

  // ── parar a fila: o pedido chega na aba em uso e a fila não pega mais ninguém ──
  await rodar("document.getElementById('auditParalelas').value = '1'");
  await rodar("window.__paradasRecebidas = 0; window.__parou = false; window.__demora = 3000; window.__coletas = []");
  await rodar("document.getElementById('auditComCorreio').checked = true");
  await filtrarPor('todos');
  await rodar("document.getElementById('btnAuditLimparSel').click()");
  const marcouParada = await rodar("(() => { ['MarinaSilva', 'ThiagoSantos503', 'JoseRibeiro495'].forEach((nick) => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => new RegExp(nick).test(r.textContent)); if (l) { const c = l.querySelector('.audit-sel'); c.checked = true; c.dispatchEvent(new Event('change')); } }); return true; })()");
  checar('consegui marcar as contas do teste de parada', marcouParada === true, String(marcouParada));
  const marcadasParaParar = await rodar("document.querySelectorAll('#auditRows tr.audit-row .audit-sel:checked').length");
  checar('três contas marcadas para o teste de parada', marcadasParaParar === 3, String(marcadasParaParar));

  await rodar("document.getElementById('btnAuditAuditar').click()");
  await rodar('new Promise(r => setTimeout(r, 1200))');   // a primeira conta já está na coleta (demora 3 s)
  const botaoParar = await rodar("(() => { const b = document.getElementById('btnAuditCancelarFila'); return b && !b.hidden ? b.textContent.trim() : 'escondido'; })()");
  checar('o botão de parar aparece durante a fila', botaoParar === '■ Parar fila', botaoParar);

  await rodar("window.__fechadas = []");
  const tParada = Date.now();
  await rodar("document.getElementById('btnAuditCancelarFila').click()");
  const statusParando = await rodar("document.getElementById('auditFilaStatus').textContent");
  checar('o painel avisa que está parando', /parando/.test(statusParando), statusParando);
  const botaoDesabilitado = await rodar("document.getElementById('btnAuditCancelarFila').disabled");
  checar('o botão de parar se desabilita ao ser usado', botaoDesabilitado === true, String(botaoDesabilitado));
  const paradasRecebidas = await rodar("window.__paradasRecebidas");
  checar('a aba em uso recebe o pedido de parada', paradasRecebidas > 0, String(paradasRecebidas));

  const statusCancelado = await esperarFila();
  const demoraParada = Date.now() - tParada;
  checar('a fila termina marcada como cancelada', /cancelada/.test(statusCancelado), statusCancelado);
  checar('parar é instantâneo: não espera a conta (3 s) terminar', demoraParada < 2500, demoraParada + ' ms');
  const fechadasNaParada = JSON.parse(await rodar('JSON.stringify(window.__fechadas)'));
  checar('parar fecha a aba que estava em uso', fechadasNaParada.length >= 1, JSON.stringify(fechadasNaParada));
  checar('parar libera as abas no config', !Object.keys(JSON.parse(fs.readFileSync(path.join(usuarioData, 'config.json'), 'utf8')).contasEmUso || {}).some((k) => fechadasNaParada.includes(Number(k))));
  const coletasDaParada = JSON.parse(await rodar("JSON.stringify(window.__coletas)"));
  checar('a fila cancelada não auditou as outras contas', coletasDaParada.length <= 1, JSON.stringify(coletasDaParada));
  const botaoVoltou = await rodar("(() => { const b = document.getElementById('btnAuditCancelarFila'); return b.textContent.trim() + '|' + (b.hidden ? 'escondido' : 'visivel'); })()");
  checar('o botão de parar volta ao normal quando a fila acaba', botaoVoltou === '■ Parar fila|escondido', botaoVoltou);

  await rodar('new Promise(r => setTimeout(r, 1500))');   // o histórico grava depois de a fila fechar
  const historicoParado = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-historico.json'), 'utf8')).execucoes.find((e) => e.cancelada);
  checar('o histórico guarda a rodada cancelada', !!historicoParado && historicoParado.falhas === 0 && historicoParado.total === 3, JSON.stringify(historicoParado && [historicoParado.total, historicoParado.ok, historicoParado.falhas, historicoParado.cancelada]));
  await rodar("window.__demora = 0");

  // ── adicionar conta na mão: o usuário digita só e-mail e senha ──
  await filtrarPor('todos');
  await rodar("(() => { const s = document.getElementById('auditSearch'); s.value = ''; s.dispatchEvent(new Event('input')); return true; })()");
  await rodar('new Promise(r => setTimeout(r, 150))');

  await rodar("document.getElementById('btnAuditNova').click()");
  const dialogoAberto = await rodar("document.getElementById('novaContaDialog').open === true");
  checar('o formulário de nova conta abre', dialogoAberto === true, String(dialogoAberto));

  // e-mail torto: recusa e não fecha
  await rodar("(() => { document.getElementById('novaContaEmail').value = 'sem-arroba'; document.getElementById('novaContaSenha').value = 'senha123'; return true; })()");
  await rodar("document.getElementById('novaContaForm').requestSubmit(document.querySelector('#novaContaForm button[value=salvar]'))");
  await rodar('new Promise(r => setTimeout(r, 250))');
  const erroDoForm = await rodar("(() => { const p = document.getElementById('novaContaErro'); return p && !p.hidden ? p.textContent : ''; })()");
  const continuaAberto = await rodar("document.getElementById('novaContaDialog').open === true");
  checar('e-mail sem formato é recusado e o formulário continua aberto', /e-mail/i.test(erroDoForm) && continuaAberto === true, erroDoForm + ' | aberto=' + continuaAberto);

  // senha curta: também recusa
  await rodar("(() => { document.getElementById('novaContaEmail').value = 'ManualDaCasa@buslink24.com'; document.getElementById('novaContaSenha').value = '123'; return true; })()");
  await rodar("document.getElementById('novaContaForm').requestSubmit(document.querySelector('#novaContaForm button[value=salvar]'))");
  await rodar('new Promise(r => setTimeout(r, 250))');
  const erroSenha = await rodar("(() => { const p = document.getElementById('novaContaErro'); return p && !p.hidden ? p.textContent : ''; })()");
  checar('senha curta é recusada', /senha/i.test(erroSenha), erroSenha);

  // dados bons: guarda e fecha
  await rodar("(() => { document.getElementById('novaContaEmail').value = 'ManualDaCasa@buslink24.com'; document.getElementById('novaContaSenha').value = 'segredoDaCasa'; const c = document.getElementById('novaContaAuditar'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()");
  await rodar("document.getElementById('novaContaForm').requestSubmit(document.querySelector('#novaContaForm button[value=salvar]'))");
  await rodar('new Promise(r => setTimeout(r, 500))');
  const fechou = await rodar("document.getElementById('novaContaDialog').open === true");
  checar('com dados bons o formulário fecha', fechou === false, 'aberto=' + fechou);

  const linhaNova = await rodar("(() => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /ManualDaCasa/i.test(r.textContent)); return l ? l.textContent.replace(/\\s+/g, ' ').slice(0, 140) : 'sem linha'; })()");
  checar('a conta nova aparece na lista e ainda sem veredito', /ManualDaCasa/i.test(linhaNova) && /Sem veredito/i.test(linhaNova), linhaNova);
  const gravada = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros.find((r) => /manualdacasa/i.test(r.email || ''));
  checar('a conta nova é guardada com a senha digitada', !!gravada && gravada.pw === 'segredoDaCasa' && gravada.fonte === 'manual', JSON.stringify(gravada && [gravada.email, gravada.fonte, gravada.pw]));
  const marcadaParaAuditar = await rodar("(() => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /ManualDaCasa/i.test(r.textContent)); const c = l && l.querySelector('.audit-sel'); return !!(c && c.checked); })()");
  checar('a conta nova já vem marcada para auditar', marcadaParaAuditar === true, String(marcadaParaAuditar));

  // repetir o mesmo e-mail não cria outra conta: só troca a senha
  const quantasAntes = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros.length;
  await rodar("document.getElementById('btnAuditNova').click()");
  await rodar("(() => { document.getElementById('novaContaEmail').value = 'manualdacasa@buslink24.com'; document.getElementById('novaContaSenha').value = 'senhaTrocada'; return true; })()");
  await rodar("document.getElementById('novaContaForm').requestSubmit(document.querySelector('#novaContaForm button[value=salvar]'))");
  await rodar('new Promise(r => setTimeout(r, 500))');
  const registrosDepois = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros;
  checar('repetir o mesmo e-mail não cria outra conta', registrosDepois.length === quantasAntes, `${quantasAntes} -> ${registrosDepois.length}`);
  checar('repetir o mesmo e-mail atualiza a senha', (registrosDepois.find((r) => /manualdacasa/i.test(r.email || '')) || {}).pw === 'senhaTrocada', String((registrosDepois.find((r) => /manualdacasa/i.test(r.email || '')) || {}).pw));

  // a auditoria completa o que faltava: nick, uid e o veredito passam a existir
  await rodar("window.__coletas = []");
  await rodar("document.getElementById('auditComCorreio').checked = false");
  await rodar("document.getElementById('btnAuditLimparSel').click()");   // só a conta nova nesta rodada
  // o jogo de mentira precisa conhecer o login da conta nova (na vida real quem responde é o jogo)
  const mapaComManual = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros
    .reduce((acc, r) => { if (r.email) acc[r.email.toLowerCase()] = r.uid || ('UID_' + String(r.email).slice(0, 6).toUpperCase()); return acc; }, {});
  await rodar('window.__uidPorEmail = ' + JSON.stringify(mapaComManual));
  const marcouManual = await rodar("(() => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /ManualDaCasa/i.test(r.textContent)); if (!l) return false; const c = l.querySelector('.audit-sel'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()");
  checar('a conta nova pode ser auditada', marcouManual === true, String(marcouManual));
  await rodar("document.getElementById('btnAuditAuditar').click()");
  const statusManual = await esperarFila();
  checar('a conta adicionada na mão é auditada', statusManual.indexOf('fila: 1/1 auditada') === 0, statusManual);
  const depoisDaAuditoria = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros.find((r) => /manualdacasa/i.test(r.email || ''));
  checar('a auditoria guardou uid, heróis e contagens da conta nova', !!depoisDaAuditoria && !!depoisDaAuditoria.uid && (depoisDaAuditoria.herois || []).some((h) => h.nome === 'Zephyr') && depoisDaAuditoria.contagens.supremos.total === 2, JSON.stringify(depoisDaAuditoria && [depoisDaAuditoria.uid, (depoisDaAuditoria.herois || []).length, depoisDaAuditoria.contagens]));
  checar('a senha digitada na mão sobreviveu à auditoria', !!depoisDaAuditoria && depoisDaAuditoria.pw === 'senhaTrocada', String(depoisDaAuditoria && depoisDaAuditoria.pw));

  // ── conta barrada pela rede ("LIMITE DE CONTAS NESTA REDE") ──
  await filtrarPor('todos');
  await rodar("document.getElementById('btnAuditNova').click()");
  await rodar("(() => { document.getElementById('novaContaEmail').value = 'limitada@buslink24.com'; document.getElementById('novaContaSenha').value = 'senhaDaRede'; const c = document.getElementById('novaContaAuditar'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()");
  await rodar("document.getElementById('novaContaForm').requestSubmit(document.querySelector('#novaContaForm button[value=salvar]'))");
  await rodar('new Promise(r => setTimeout(r, 500))');
  // o jogo de mentira: esta é a 5ª conta da rede, então mostra a parede e não deixa entrar
  await rodar("window.__limitadas = ['limitada@buslink24.com']");
  await rodar("(() => { const s = document.getElementById('auditSearch'); s.value = ''; s.dispatchEvent(new Event('input')); return true; })()");
  await rodar("document.getElementById('btnAuditLimparSel').click()");
  const marcouLimitada = await rodar("(() => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /limitada@/i.test(r.textContent)); if (!l) return false; const c = l.querySelector('.audit-sel'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()");
  checar('a conta barrada pela rede pode ser selecionada', marcouLimitada === true, String(marcouLimitada));

  const comecouEm = Date.now();
  await rodar("document.getElementById('btnAuditAuditar').click()");
  const statusLimitada = await esperarFila();
  const levouMs = Date.now() - comecouEm;
  checar('o painel conta o limite de rede separado das falhas', /0\/1 auditada\(s\), 1 com limite de rede/.test(statusLimitada), statusLimitada);
  checar('não espera o tempo todo do login quando a rede barra a conta', levouMs < 20000, levouMs + ' ms');

  await rodar('new Promise(r => setTimeout(r, 1500))');
  const linhaLimitada = await rodar("(() => { const l = [...document.querySelectorAll('#auditRows tr.audit-row')].find((r) => /limitada@/i.test(r.textContent)); return l ? l.textContent.replace(/\\s+/g, ' ').slice(0, 160) : 'sem linha'; })()");
  checar('a linha mostra o veredito Limite de rede', /Limite de rede/.test(linhaLimitada), linhaLimitada);
  const gravadaLimitada = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros.find((r) => /limitada@/i.test(r.email || ''));
  checar('o motivo fica guardado na conta (limiteRede)', !!gravadaLimitada && gravadaLimitada.limiteRede === true && /limite de rede/i.test(gravadaLimitada.erro || ''), JSON.stringify(gravadaLimitada && [gravadaLimitada.limiteRede, (gravadaLimitada.erro || '').slice(0, 70)]));

  const soLimite = await rodar("(() => { const s = document.getElementById('auditStatus'); s.value = 'limite'; s.dispatchEvent(new Event('change')); return new Promise((r) => setTimeout(() => r([...document.querySelectorAll('#auditRows tr.audit-row')].map((l) => (l.textContent.match(/[^\\s]+@[^\\s]+/) || [''])[0])), 150)); })()");
  checar('o filtro \"Limite de rede\" mostra só as contas barradas', Array.isArray(soLimite) && soLimite.length === 1 && /limitada@/i.test(soLimite[0] || ''), JSON.stringify(soLimite));
  await rodar("(() => { const s = document.getElementById('auditStatus'); s.value = 'todas'; s.dispatchEvent(new Event('change')); return true; })()");

  const corridaLimitada = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-historico.json'), 'utf8')).execucoes.find((e) => (e.contas || []).some((c) => c.limiteRede));
  checar('o histórico guarda o limite de rede por conta', !!corridaLimitada && /limite de rede/i.test(((corridaLimitada.contas || []).find((c) => c.limiteRede) || {}).erro || ''), JSON.stringify(corridaLimitada && corridaLimitada.observacoes));
  await rodar("window.__limitadas = []");

  const errosPainel = await rodar("(() => { const t = document.getElementById('auditToast'); return t ? t.textContent : ''; })()");
  if (errosPainel && /Não consegui|Falha/.test(errosPainel)) checar('nenhum erro de painel', false, errosPainel);

  /* tempo real: com a aba aberta, o painel relê o save sozinho (só leitura, sem "parar") */
  await rodar(`document.querySelector('#grid webview').executeJavaScript(${JSON.stringify(
    "window.__chamadasVivo = []; window.__viAuditor.auditarAgora = async function (uid, op) { window.__chamadasVivo.push(op || null); return { uid: 'UID_SYNC', nick: 'VindaDaAba', status: 'boa', contagens: { miticos: { itens: 0, herois: 0, total: 0 }, supremos: { itens: 0, herois: 0, total: 0 } }, herois: [], itens: [{ nome: 'Espada ao Vivo', r: 3 }], atualizadoEm: Date.now() }; }; true",
  )}, true)`);
  await rodar("(()=>{const w=document.querySelector('#grid webview');w.__urlReal=w.getURL;w.getURL=()=>'https://valoridle.com.br/';return true})()");
  await new Promise((r) => setTimeout(r, 16500));
  await rodar("(()=>{const w=document.querySelector('#grid webview');w.getURL=w.__urlReal;delete w.__urlReal;return true})()");
  const vivo = JSON.parse(fs.readFileSync(path.join(usuarioData, 'valor-auditoria.json'), 'utf8')).registros.find((r) => r.uid === 'UID_SYNC');
  checar('itens da aba aberta atualizam sozinhos (tempo real)', !!vivo && JSON.stringify(vivo.itens || []).includes('Espada ao Vivo'), JSON.stringify(vivo && vivo.itens));
  const opsVivo = await rodar("document.querySelector('#grid webview').executeJavaScript('JSON.stringify(window.__chamadasVivo)', true)");
  checar('leitura ao vivo pede modo só leitura', /"aoVivo":true/.test(opsVivo), opsVivo);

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

  try {
    fs.rmSync(usuarioData, { recursive: true, force: true, maxRetries: 3 });
  } catch (err) {
    console.warn('Não consegui limpar os dados temporários do teste:', err.code);
  } finally {
    app.exit(falhas.length || erroFatal ? 1 : 0);
  }
});
