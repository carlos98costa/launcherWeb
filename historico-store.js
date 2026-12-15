'use strict';

/**
 * Histórico das rodadas (auditoria em massa e rodada de cupons).
 *
 * Cada execução guarda o que aconteceu conta por conta: fase, tempo, o que foi
 * encontrado e, quando falhou, o motivo + os logs da aba (do jogo e do auditor)
 * para dar para descobrir a causa depois.
 *
 * O arquivo é `valor-historico.json`, ao lado da auditoria, no userData.
 */

const fs = require('fs');
const path = require('path');

const NOME_ARQUIVO = 'valor-historico.json';
const MAX_EXECUCOES = 60; // as mais recentes
const MAX_CONTAS = 400; // contas guardadas por execução
const MAX_LOG = 40; // linhas de log por conta

function agoraLocal() {
  const d = new Date();
  const p = (n, casas = 2) => String(n).padStart(casas, '0');
  const tz = -d.getTimezoneOffset();
  const sinal = tz >= 0 ? '+' : '-';
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `${sinal}${p(Math.floor(Math.abs(tz) / 60))}:${p(Math.abs(tz) % 60)}`
  );
}

function novoId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

/** limita o que vem de fora, para o arquivo não crescer sem controle */
function limparTexto(valor, limite = 400) {
  const texto = valor == null ? '' : String(valor);
  return texto.length > limite ? texto.slice(0, limite) + '…' : texto;
}

function limparLog(log) {
  if (!Array.isArray(log)) return [];
  return log
    .filter((linha) => linha != null && String(linha).trim() !== '')
    .slice(-MAX_LOG)
    .map((linha) => limparTexto(linha, 500));
}

/** duração da conta: vem pronta ou sai dos carimbos (inicio 0 é válido) */
function duracaoConta(conta) {
  const pronta = Number(conta && conta.duracao);
  if (pronta > 0) return pronta;
  const inicio = Number(conta && conta.inicio) || 0;
  const fim = Number(conta && conta.fim) || 0;
  return fim > inicio ? fim - inicio : 0;
}

/** deixa a execução no formato que o arquivo guarda (e o painel lê) */
function prepararExecucao(bruta) {
  const contas = (Array.isArray(bruta && bruta.contas) ? bruta.contas : []).slice(0, MAX_CONTAS).map((conta) => ({
    chave: limparTexto(conta.chave, 80),
    nick: limparTexto(conta.nick, 40),
    email: limparTexto(conta.email, 120),
    uid: limparTexto(conta.uid, 80),
    aba: Number.isFinite(Number(conta.aba)) ? Number(conta.aba) : null,
    inicio: Number(conta.inicio) || 0,
    fim: Number(conta.fim) || 0,
    duracao: duracaoConta(conta),
    ok: !!conta.ok,
    fase: limparTexto(conta.fase, 40),
    erro: conta.erro ? limparTexto(conta.erro, 400) : null,
    erroColeta: conta.erroColeta ? limparTexto(conta.erroColeta, 300) : null,
    limiteRede: conta.limiteRede === true,
    resultado: limparTexto(conta.resultado, 300),
    achou: conta.achou && typeof conta.achou === 'object' ? conta.achou : null,
    log: limparLog(conta.log),
  }));

  const inicio = Number(bruta && bruta.inicio) || Date.now();
  const fim = Number(bruta && bruta.fim) || 0;
  return {
    id: limparTexto((bruta && bruta.id) || novoId(), 60),
    tipo: bruta && ['cupons', 'correio_baus'].includes(bruta.tipo) ? bruta.tipo : 'auditar',
    oQue: limparTexto((bruta && bruta.oQue) || (bruta && bruta.tipo === 'cupons' ? 'Resgate de cupons' : 'Auditoria'), 60),
    inicio,
    fim,
    duracao: Math.max(0, fim ? fim - inicio : Number(bruta && bruta.duracao) || 0),
    paralelas: Math.max(1, Number(bruta && bruta.paralelas) || 1),
    total: Number.isFinite(Number(bruta && bruta.total)) ? Number(bruta.total) : contas.length,
    ok: contagem(bruta, contas, true),
    falhas: contagem(bruta, contas, false),
    cancelada: !!(bruta && bruta.cancelada),
    emAndamento: !!(bruta && bruta.emAndamento) && !fim,
    quando: limparTexto((bruta && bruta.quando) || agoraLocal(), 30),
    observacoes: limparTexto((bruta && bruta.observacoes) || '', 600),
    contas,
  };
}

/**
 * Conta os resultados a partir da própria lista de contas — assim o resumo do
 * histórico nunca discorda do que está guardado. Só usa o número declarado
 * enquanto não há nenhuma conta registrada (rodada que acabou de começar).
 */
function contagem(bruta, contas, sucesso) {
  if (contas.length) return contas.filter((c) => (sucesso ? c.ok : !c.ok)).length;
  const declarado = Number(bruta && (sucesso ? bruta.ok : bruta.falhas));
  return Number.isFinite(declarado) ? declarado : 0;
}

function criarHistorico(diretorio) {
  const arquivo = path.join(diretorio, NOME_ARQUIVO);

  function ler() {
    let execucoes = [];
    let atualizadoEm = null;
    let ilegivel = false;
    try {
      if (fs.existsSync(arquivo)) {
        const bruto = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
        const lista = Array.isArray(bruto) ? bruto : Array.isArray(bruto && bruto.execucoes) ? bruto.execucoes : [];
        atualizadoEm = (bruto && bruto.atualizadoEm) || null;
        execucoes = lista.filter((e) => e && typeof e === 'object').map(prepararExecucao);
      }
    } catch (err) {
      ilegivel = true;
      console.warn('[VI historico] Não consegui ler o histórico:', err && err.message);
      execucoes = [];
    }
    return { execucoes, atualizadoEm, ilegivel, arquivo };
  }

  function gravar(execucoes) {
    const conteudo = {
      versao: 1,
      atualizadoEm: Date.now(),
      execucoes: execucoes.slice(0, MAX_EXECUCOES),
    };
    fs.mkdirSync(diretorio, { recursive: true });
    fs.writeFileSync(arquivo, JSON.stringify(conteudo, null, 2), 'utf8');
    return conteudo;
  }

  /** abre uma execução (fica gravada já no começo, para sobreviver a uma queda) */
  function iniciar(execucao) {
    const { execucoes } = ler();
    const nova = prepararExecucao({ ...execucao, id: (execucao && execucao.id) || novoId(), emAndamento: true });
    const proximas = [nova, ...execucoes.filter((e) => e.id !== nova.id)];
    gravar(proximas);
    return nova;
  }

  /** atualiza uma execução pelo id (usado a cada conta terminada e no fim) */
  function atualizar(id, dados) {
    const { execucoes } = ler();
    const pos = execucoes.findIndex((e) => e.id === id);
    const base = pos >= 0 ? execucoes[pos] : { id };
    const atualizada = prepararExecucao({ ...base, ...(dados || {}), id });
    if (pos >= 0) execucoes[pos] = atualizada;
    else execucoes.unshift(atualizada);
    gravar(execucoes);
    return atualizada;
  }

  function adicionar(execucao) {
    const nova = prepararExecucao(execucao);
    const { execucoes } = ler();
    gravar([nova, ...execucoes.filter((e) => e.id !== nova.id)]);
    return nova;
  }

  function limpar() {
    gravar([]);
    return { execucoes: [] };
  }

  return { arquivo, ler, iniciar, atualizar, adicionar, limpar };
}

module.exports = { criarHistorico, prepararExecucao, NOME_ARQUIVO, MAX_EXECUCOES, MAX_LOG, agoraLocal };
