'use strict';

/** Histórico das rodadas: registrar, atualizar enquanto roda, podar e sobreviver a arquivo corrompido. */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarHistorico, prepararExecucao, MAX_EXECUCOES, MAX_LOG } = require('./historico-store.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-historico-'));
const hist = criarHistorico(dir);

assert.strictEqual(prepararExecucao({ tipo: 'correio_baus', oQue: 'Coleta de correio e abertura de baús' }).tipo, 'correio_baus');

// 1) abre uma execução: já fica gravada, marcada como em andamento
const aberta = hist.iniciar({ tipo: 'auditar', total: 2, paralelas: 3, inicio: 1_700_000_000_000 });
assert.ok(aberta.id, 'gera id');
assert.strictEqual(aberta.emAndamento, true);
assert.strictEqual(aberta.tipo, 'auditar');
assert.strictEqual(aberta.paralelas, 3);
assert.strictEqual(hist.ler().execucoes.length, 1);
assert.strictEqual(hist.ler().execucoes[0].emAndamento, true, 'sobrevive a uma queda no meio da rodada');

// 2) atualiza a cada conta terminada
hist.atualizar(aberta.id, {
  contas: [
    { chave: 'u:1', nick: 'ShadowWolf', aba: 1, inicio: 1_700_000_000_000, fim: 1_700_000_012_000, ok: true, resultado: 'Boa · 2 supremos', achou: { supremos: 2, miticos: 5 } },
  ],
});
let guardada = hist.ler().execucoes[0];
assert.strictEqual(guardada.contas.length, 1);
assert.strictEqual(guardada.contas[0].duracao, 12_000, 'calcula a duração da conta');
assert.strictEqual(guardada.contas[0].achou.supremos, 2);
assert.strictEqual(guardada.ok, 1, 'conta os ok sozinho quando não foi dito');

// 3) fecha a execução com uma falha que traz motivo + logs
hist.atualizar(aberta.id, {
  fim: 1_700_000_030_000,
  duracao: 30_000,
  ok: 1,
  falhas: 1,
  emAndamento: false,
  contas: [
    { chave: 'u:1', nick: 'ShadowWolf', ok: true, inicio: 0, fim: 12_000, resultado: 'Ruim · sem supremo' },
    {
      chave: 'u:2',
      nick: 'IceAxe',
      ok: false,
      inicio: 12_000,
      fim: 30_000,
      fase: 'login',
      erro: 'a conta não logou a tempo (aba 2)',
      log: ['[VI aud] sem sessão', 'login: preencheu e enviou', 'aguardando ACCT().user …'],
    },
  ],
});
guardada = hist.ler().execucoes[0];
assert.strictEqual(guardada.emAndamento, false, 'fim da marca de em andamento');
assert.strictEqual(guardada.duracao, 30_000);
assert.strictEqual(guardada.ok, 1);
assert.strictEqual(guardada.falhas, 1);
assert.strictEqual(guardada.contas[0].duracao, 12_000);
assert.strictEqual(guardada.contas[1].fase, 'login');
assert.ok(/não logou a tempo/.test(guardada.contas[1].erro));
assert.strictEqual(guardada.contas[1].log.length, 3, 'guarda os logs da aba para investigar');
assert.ok(/sem sessão/.test(guardada.contas[1].log[0]));
assert.ok(guardada.quando && /T/.test(guardada.quando), 'guarda quando aconteceu: ' + guardada.quando);

// 4) execuções novas entram na frente e o id não é duplicado
const outra = hist.iniciar({ tipo: 'cupons', total: 1 });
assert.strictEqual(hist.ler().execucoes.length, 2);
assert.strictEqual(hist.ler().execucoes[0].id, outra.id, 'a mais recente vem primeiro');
hist.atualizar(aberta.id, { fim: 1_700_000_030_000 });
assert.strictEqual(hist.ler().execucoes.length, 2, 'atualizar não cria linha nova');

// 5) poda: guarda só as MAX_EXECUCOES mais recentes; log por conta é limitado
for (let i = 0; i < MAX_EXECUCOES + 5; i++) hist.iniciar({ tipo: 'auditar', total: 1 });
assert.strictEqual(hist.ler().execucoes.length, MAX_EXECUCOES, 'poda o histórico antigo');
const muitoLog = hist.adicionar({ tipo: 'auditar', total: 1, contas: [{ chave: 'x', log: Array.from({ length: MAX_LOG + 20 }, (_, i) => 'linha ' + i) }] });
assert.strictEqual(muitoLog.contas[0].log.length, MAX_LOG, 'guarda só o fim do log');
assert.ok(muitoLog.contas[0].log[MAX_LOG - 1].endsWith(String(MAX_LOG + 19)), 'o corte preserva as últimas linhas');

// 6) textos gigantes são cortados (o arquivo não cresce sem controle)
const grande = prepararExecucao({ tipo: 'auditar', observacoes: 'a'.repeat(2000), contas: [{ chave: 'y', erro: 'b'.repeat(2000) }] });
assert.ok(grande.observacoes.length < 700 && grande.contas[0].erro.length < 500, 'corta textos longos');

// 7) limpar esvazia
assert.deepStrictEqual(hist.limpar(), { execucoes: [] });
assert.deepStrictEqual(hist.ler().execucoes, []);

// 8) arquivo corrompido não derruba o painel
fs.writeFileSync(hist.arquivo, '{nao é json', 'utf8');
const lido = hist.ler();
assert.deepStrictEqual(lido.execucoes, []);
assert.strictEqual(lido.ilegivel, true);
hist.iniciar({ tipo: 'auditar', total: 1 });
assert.strictEqual(hist.ler().execucoes.length, 1, 'recupera na próxima gravação');

fs.rmSync(dir, { recursive: true, force: true });
console.log('OK: histórico das rodadas — abre em andamento, atualiza por conta, guarda falha com motivo+log, poda, corta texto e recupera arquivo corrompido');
