'use strict';

/**
 * Armazenamento local da auditoria do Valor Idle.
 *
 * Guarda os registros (contas criadas pelo userscript) num JSON no userData do
 * launcher. A mesclagem é o ponto delicado: importar o mesmo arquivo duas vezes,
 * ou puxar das abas abertas, não pode duplicar conta nem perder heróis já lidos.
 *
 * Regras:
 *  - identidade do registro: uid quando existe; senão o e-mail em minúsculas.
 *    Os dois índices apontam para a mesma linha, então um registro que nasceu
 *    "pendente" (sem uid) e depois ganhou uid continua sendo a mesma conta.
 *  - ao casar duas versões, a mais recente (updatedAt/createdAt) vence campo a
 *    campo, mas campo ausente na mais nova não apaga o da mais antiga.
 *  - a lista de heróis nunca encolhe por falta de dado: só é substituída quando
 *    a versão que chega tem heróis com nome.
 */

const fs = require('fs');
const path = require('path');

const NOME_ARQUIVO = 'valor-auditoria.json';

function normalizarEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function idDoRegistro(registro) {
  const uid = String((registro && registro.uid) || '').trim();
  if (uid) return 'u:' + uid;
  const email = normalizarEmail(registro && registro.email);
  return email ? 'e:' + email : '';
}

function carimbo(registro) {
  const valor = Number((registro && (registro.atualizadoEm || registro.updatedAt || registro.criadoEm || registro.createdAt)) || 0);
  return Number.isFinite(valor) ? valor : 0;
}

function temHerois(registro) {
  return Array.isArray(registro && registro.herois) && registro.herois.length > 0;
}

/** campos de um herói que uma leitura pior não pode apagar (ex.: detalhe não abriu) */
const CAMPOS_DO_HEROI = ['atributos', 'potencial', 'potencialFaixa', 'poderNumero', 'poder', 'raridade', 'nivel'];

/**
 * Funde duas listas de heróis pelo id: a lista nova manda na ordem e na existência,
 * mas um campo que a leitura nova não trouxe é aproveitado da antiga.
 */
function mesclarHerois(novos, antigos) {
  if (!Array.isArray(novos) || !novos.length) return antigos;
  if (!Array.isArray(antigos) || !antigos.length) return novos;

  const porId = new Map();
  for (const heroi of antigos) if (heroi && heroi.id != null) porId.set(String(heroi.id), heroi);

  return novos.map((heroi) => {
    const velho = heroi && heroi.id != null ? porId.get(String(heroi.id)) : null;
    if (!velho) return heroi;
    const juntos = { ...heroi };
    for (const campo of CAMPOS_DO_HEROI) {
      const temNovo = juntos[campo] !== undefined && juntos[campo] !== null && juntos[campo] !== '';
      const temVelho = velho[campo] !== undefined && velho[campo] !== null && velho[campo] !== '';
      if (!temNovo && temVelho) juntos[campo] = velho[campo];
    }
    return juntos;
  });
}

/** campos que uma leitura vazia não pode apagar (senha, apelido, data de criação…) */
const CAMPOS_PROTEGIDOS = ['pw', 'nick', 'uid', 'email', 'criadoEm', 'createdAt', 'fonte', 'status'];

/** junta dois registros da mesma conta: o mais novo vence, sem perder dado do antigo */
function mesclarRegistro(antigo, novo) {
  const base = carimbo(novo) >= carimbo(antigo) ? { ...antigo, ...novo } : { ...novo, ...antigo };

  // Lista de heróis: fica a que tem heróis; se as duas têm, fica a da versão mais nova,
  // aproveitando por herói os campos que a leitura nova não trouxe (atributos, potencial…).
  if (!temHerois(base)) {
    const alternativa = temHerois(novo) ? novo.herois : temHerois(antigo) ? antigo.herois : null;
    if (alternativa) base.herois = alternativa;
  } else {
    // a lista que perdeu o carimbo ainda serve de reserva para os campos que faltaram
    const outra = antigo.herois === base.herois ? novo.herois : antigo.herois;
    base.herois = mesclarHerois(base.herois, outra);
  }

  // Cupons: mapa código → resultado. Junta os dois lados (nunca perde um código já
  // resgatado) e, no código repetido, fica o resultado da leitura mais nova.
  const cuponsAntigo = (antigo && antigo.cupons) || {};
  const cuponsNovo = (novo && novo.cupons) || {};
  if (Object.keys(cuponsAntigo).length || Object.keys(cuponsNovo).length) {
    base.cupons = carimbo(novo) >= carimbo(antigo)
      ? { ...cuponsAntigo, ...cuponsNovo }
      : { ...cuponsNovo, ...cuponsAntigo };
  }

  // uid e e-mail que existirem em qualquer das versões sobrevivem
  if (!base.uid && (antigo.uid || novo.uid)) base.uid = antigo.uid || novo.uid;
  if (!base.email && (antigo.email || novo.email)) base.email = antigo.email || novo.email;

  // O jogo não devolve senha, data de criação nem apelido na leitura da aba: um valor
  // vazio na versão mais nova não pode passar por cima de um preenchido na antiga —
  // é o caso da conta adicionada na mão (e-mail + senha) que depois é auditada.
  const vazio = (valor) => valor === undefined || valor === null || valor === '';
  for (const campo of CAMPOS_PROTEGIDOS) {
    if (vazio(base[campo]) && !vazio(antigo[campo])) base[campo] = antigo[campo];
  }

  return base;
}

function criarStore(diretorio) {
  const arquivo = path.join(diretorio, NOME_ARQUIVO);

  function ler() {
    let registros = [];
    let atualizadoEm = null;
    let ilegivel = false;
    try {
      if (fs.existsSync(arquivo)) {
        const bruto = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
        const lista = Array.isArray(bruto) ? bruto : Array.isArray(bruto && bruto.registros) ? bruto.registros : [];
        atualizadoEm = (bruto && bruto.atualizadoEm) || null;
        let descartados = 0;
        for (const item of lista) {
          if (!item || typeof item !== 'object' || !idDoRegistro(item)) {
            descartados += 1;
            continue;
          }
          registros.push(item);
        }
        if (descartados) console.warn('[VI] registros sem uid/e-mail ignorados:', descartados);
      }
    } catch (err) {
      ilegivel = true;
      console.warn('[VI] Não consegui ler a auditoria salva:', err.message);
    }
    return { registros, atualizadoEm, ilegivel };
  }

  function gravar(registros) {
    const conteudo = { atualizadoEm: Date.now(), registros };
    const temporario = arquivo + '.tmp';
    fs.mkdirSync(diretorio, { recursive: true });
    fs.writeFileSync(temporario, JSON.stringify(conteudo), 'utf8');
    fs.renameSync(temporario, arquivo);
    return { registros, atualizadoEm: conteudo.atualizadoEm };
  }

  /** mescla uma lista (import de JSON, dados das abas) com o que já está salvo */
  function mesclar(novos) {
    const atuais = ler().registros;
    const indice = new Map();
    atuais.forEach((registro, posicao) => {
      const id = idDoRegistro(registro);
      if (id) indice.set(id, posicao);
      const email = normalizarEmail(registro.email);
      if (email) indice.set('e:' + email, posicao);
    });

    const lista = atuais.slice();
    let adicionados = 0;
    let atualizados = 0;
    let ignorados = 0;

    for (const bruto of Array.isArray(novos) ? novos : []) {
      if (!bruto || typeof bruto !== 'object') {
        ignorados += 1;
        continue;
      }
      const id = idDoRegistro(bruto);
      if (!id || id === 'e:') {
        ignorados += 1;
        continue;
      }
      const posicao = indice.has(id) ? indice.get(id) : indice.has('e:' + normalizarEmail(bruto.email)) ? indice.get('e:' + normalizarEmail(bruto.email)) : -1;

      if (posicao < 0) {
        lista.push(bruto);
        const novaPosicao = lista.length - 1;
        indice.set(id, novaPosicao);
        const email = normalizarEmail(bruto.email);
        if (email) indice.set('e:' + email, novaPosicao);
        adicionados += 1;
        continue;
      }

      lista[posicao] = mesclarRegistro(lista[posicao], bruto);
      indice.set(idDoRegistro(lista[posicao]) || id, posicao);
      const email = normalizarEmail(lista[posicao].email);
      if (email) indice.set('e:' + email, posicao);
      atualizados += 1;
    }

    const salvo = gravar(lista);
    return { ...salvo, resumo: { adicionados, atualizados, ignorados, total: lista.length } };
  }

  function remover(ids) {
    const alvo = new Set((Array.isArray(ids) ? ids : [ids]).map((id) => String(id || '').trim()).filter(Boolean));
    const restantes = ler().registros.filter((registro) => {
      const uid = String((registro && registro.uid) || '').trim();
      const email = normalizarEmail(registro && registro.email);
      return !(alvo.has(uid) || alvo.has(email) || alvo.has(idDoRegistro(registro)));
    });
    return gravar(restantes);
  }

  function limpar() {
    return gravar([]);
  }

  return { arquivo, ler, gravar, mesclar, remover, limpar };
}

module.exports = { criarStore, mesclarRegistro, idDoRegistro, normalizarEmail };
