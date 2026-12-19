/* Painel de auditoria do Valor Idle.
 *
 * Mostra os registros que o userscript salva (importados do JSON exportado ou
 * puxados das abas abertas no launcher), resume o que cada conta rendeu e abre a
 * conta num painel do launcher, já com o login preenchido.
 *
 * Arquivo separado do renderer.js de propósito: a grade/abas continuam lá, aqui
 * fica só o painel. Depende de dois globais do renderer: config e
 * lastFocusedAccountId (ambos declarados em escopo de script clássico).
 */
(() => {
  'use strict';

  const auditView = document.getElementById('auditView');
  const btnAudit = document.getElementById('btnAudit');
  if (!auditView || !btnAudit) return;

  const URL_JOGO = 'https://valoridle.com.br/';
  const CHAVE_ABAS = 'vi_auditoria'; // localStorage que o userscript mantém no jogo

  const el = {
    subtitle: document.getElementById('auditSubtitle'),
    stats: document.getElementById('auditStats'),
    search: document.getElementById('auditSearch'),
    filtro: document.getElementById('auditStatus'),
    sort: document.getElementById('auditSort'),
    dados: document.getElementById('auditDados'),
    heroiRar: document.getElementById('auditHeroiRar'),
    heroiPot: document.getElementById('auditHeroiPot'),
    selTodas: document.getElementById('auditSelTodas'),
    selInfo: document.getElementById('auditSelInfo'),
    btnAuditar: document.getElementById('btnAuditAuditar'),
    btnCupons: document.getElementById('btnAuditCupons'),
    btnCorreioBaus: document.getElementById('btnAuditCorreioBaus'),
    comCorreio: document.getElementById('auditComCorreio'),
    btnCuponsEditor: document.getElementById('btnAuditCuponsEditor'),
    btnCuponsSalvar: document.getElementById('btnAuditCuponsSalvar'),
    btnCuponsFechar: document.getElementById('btnAuditCuponsFechar'),
    cuponsEditor: document.getElementById('auditCuponsEditor'),
    cuponsTexto: document.getElementById('auditCuponsTexto'),
    cuponsQtd: document.getElementById('auditCuponsQtd'),
    btnHistorico: document.getElementById('btnAuditHistorico'),
    histQtd: document.getElementById('auditHistoricoQtd'),
    historicoBloco: document.getElementById('auditHistorico'),
    histLista: document.getElementById('histLista'),
    histResumo: document.getElementById('histResumo'),
    btnHistAtualizar: document.getElementById('btnHistAtualizar'),
    btnHistExportar: document.getElementById('btnHistExportar'),
    btnHistLimpar: document.getElementById('btnHistLimpar'),
    btnHistFechar: document.getElementById('btnHistFechar'),
    btnCancelarFila: document.getElementById('btnAuditCancelarFila'),
    btnLimparSel: document.getElementById('btnAuditLimparSel'),
    fecharAbas: document.getElementById('auditFecharAbas'),
    paralelas: document.getElementById('auditParalelas'),
    filaStatus: document.getElementById('auditFilaStatus'),
    table: document.getElementById('auditTable'),
    rows: document.getElementById('auditRows'),
    empty: document.getElementById('auditEmpty'),
    file: document.getElementById('auditFile'),
    btnImport: document.getElementById('btnAuditImport'),
    btnNovaConta: document.getElementById('btnAuditNova'),
    novaContaDialog: document.getElementById('novaContaDialog'),
    novaContaForm: document.getElementById('novaContaForm'),
    novaContaEmail: document.getElementById('novaContaEmail'),
    novaContaSenha: document.getElementById('novaContaSenha'),
    novaContaAuditar: document.getElementById('novaContaAuditar'),
    novaContaErro: document.getElementById('novaContaErro'),
    btnSync: document.getElementById('btnAuditSync'),
    btnJson: document.getElementById('btnAuditExportJson'),
    btnCsv: document.getElementById('btnAuditExportCsv'),
    btnClear: document.getElementById('btnAuditClear'),
    btnBack: document.getElementById('btnAuditBack'),
    rodar: document.getElementById('btnAuditRodar'),
    parar: document.getElementById('btnAuditParar'),
    status: document.getElementById('auditRunStatus'),
  };

  const estado = {
    registros: [],
    atualizadoEm: null,
    busca: '',
    filtro: 'todas',
    filtroDados: 'todos',
    /** conta com pelo menos um herói desta raridade mínima (5 mítico, 6 supremo) e potencial > filtroPot */
    filtroHeroiR: 'todos',
    filtroPot: 0,
    ordem: 'recentes',
    expandidos: new Set(),
    selecionados: new Set(),
    reservadas: new Set(),
    falhas: [],
    fila: null,
    filaResumo: '',
    historico: [],
    histAbertos: new Set(),
    carregando: false,
  };

  const CATEGORIAS = { boa: 'Boa', ruim: 'Ruim', parcial: 'Parcial', pendente: 'Sem veredito', limite: 'Limite de rede', falha: 'Falhou' };
  const RARIDADE = { 5: 'Mítico', 6: 'Supremo' };

  /* ------------------------------ DOM ------------------------------ */

  function h(tag, attrs, ...filhos) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [chave, valor] of Object.entries(attrs)) {
        if (valor === null || valor === undefined || valor === false) continue;
        if (chave === 'class') node.className = valor;
        else if (chave === 'text') node.textContent = String(valor);
        else if (chave === 'dataset') Object.assign(node.dataset, valor);
        else if (chave === 'style') node.style.cssText = valor;
        else if (chave.startsWith('on') && typeof valor === 'function') node.addEventListener(chave.slice(2), valor);
        else node.setAttribute(chave, valor === true ? '' : String(valor));
      }
    }
    for (const filho of filhos.flat(3)) {
      if (filho === null || filho === undefined || filho === false || filho === '') continue;
      node.append(filho instanceof Node ? filho : document.createTextNode(String(filho)));
    }
    return node;
  }

  let timerToast = 0;
  function toast(mensagem, tipo = 'ok') {
    let caixa = document.getElementById('auditToast');
    if (!caixa) {
      caixa = h('div', { id: 'auditToast', class: 'audit-toast' });
      document.body.appendChild(caixa);
    }
    caixa.textContent = mensagem;
    caixa.dataset.tipo = tipo;
    caixa.classList.add('show');
    clearTimeout(timerToast);
    timerToast = setTimeout(() => caixa.classList.remove('show'), 3600);
  }

  const fmtNum = (n) => Number(n || 0).toLocaleString('pt-BR');

  /* ---------------- cupons ---------------- */

  /** a mesma lista que o auditor usa como reserva (config.cupons manda, quando existe) */
  const CUPONS_PADRAO = [
    'BETA2ON', 'VALOR2MIL', 'ISATEAMO', 'BETALINDO', 'VALOR',
    'BETACHINA', 'BETASABADO', 'BETALEGAL', 'BETA3K', 'BEMVINDOVLAD',
  ];

  /** o jogo aceita cupom como maiúsculas + letras/números, de 4 a 24 caracteres */
  function normalizarCodigo(codigo) {
    const texto = String(codigo == null ? '' : codigo).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return texto.length >= 4 && texto.length <= 24 ? texto : '';
  }

  function cuponsDaConfig() {
    const bruto = typeof config === 'object' && config && Array.isArray(config.cupons) ? config.cupons : CUPONS_PADRAO;
    const vistos = new Set();
    const lista = [];
    for (const item of bruto) {
      const codigo = normalizarCodigo(item);
      if (!codigo || vistos.has(codigo)) continue;
      vistos.add(codigo);
      lista.push(codigo);
    }
    return lista;
  }

  /** como o jogo devolve o motivo da recusa, traduzido para uma etiqueta curta */
  const CUPOM_ROTULO = {
    ok: 'resgatado',
    'ja-usado': 'já usado nesta conta',
    esgotado: 'promoção esgotada',
    expirado: 'cupom vencido',
    encerrado: 'promoção encerrada',
    invalido: 'código inválido',
    bloqueado: 'o jogo pediu para esperar 1 hora',
    'sem-resposta': 'o jogo não respondeu — tenta de novo',
    'sem-login': 'precisa estar logado',
    erro: 'erro no resgate',
  };

  /**
   * Cupom "resolvido" = o jogo já respondeu sobre ele nesta conta, então não se tenta mais:
   * se o prêmio chegou, foi usado agora; se veio "já usado"/"venceu"/"inválido", já tinha
   * sido usado (ou não serve). Só fica pendente o que o jogo não respondeu (ou pediu para
   * esperar / faltou a tela do Correio) — esse não diz nada sobre o código.
   */
  const CUPOM_FECHADO = new Set(['ok', 'ja-usado', 'esgotado', 'expirado', 'encerrado', 'invalido']);
  const cupomFechado = (anotado) => Boolean(anotado && CUPOM_FECHADO.has(String(anotado.r || '')));

  function fmtData(ms) {
    const n = Number(ms || 0);
    if (!n) return '—';
    const data = new Date(n);
    if (Number.isNaN(data.getTime())) return '—';
    return data.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  /* ------------------------- normalização ------------------------- */

  function contar(item) {
    if (!item || typeof item !== 'object') return { itens: 0, herois: 0, total: 0 };
    const itens = Number(item.itens) || 0;
    const herois = Number(item.herois) || 0;
    return { itens, herois, total: Number(item.total) || itens + herois };
  }

  /** aceita os dois formatos que já circularam: contagens.* (atual) e * na raiz (antigo) */
  function normalizar(bruto) {
    if (!bruto || typeof bruto !== 'object') return null;
    const uid = String(bruto.uid || '').trim();
    const email = String(bruto.email || '').trim().toLowerCase();
    if (!uid && !email) return null;

    const contagens = bruto.contagens && typeof bruto.contagens === 'object' ? bruto.contagens : {};
    const miticosBruto = contagens.miticos || bruto.miticos || bruto['míticos'] || null;
    const supremosBruto = contagens.supremos || bruto.supremos || null;
    const miticos = contar(miticosBruto);
    const supremos = contar(supremosBruto);
    const temContagem = Boolean(miticosBruto || supremosBruto);

    // a auditoria só se interessa por heróis míticos e supremos (registros antigos ainda trazem lendários e abaixo)
    const herois = (Array.isArray(bruto.herois) ? bruto.herois : []).filter(
      (item) => item && typeof item === 'object' && (item.r == null || Number(item.r) >= 5),
    );
    const heroisLidos = herois.filter((item) => item.nome);
    const cupons = bruto.cupons && typeof bruto.cupons === 'object' ? bruto.cupons : {};
    const listaCupons = cuponsDaConfig();
    const cuponsOk = listaCupons.filter((codigo) => cupons[codigo] && cupons[codigo].r === 'ok');
    const cuponsResolvidos = listaCupons.filter((codigo) => cupomFechado(cupons[codigo]));
    const cuponsUsados = cuponsResolvidos.filter((codigo) => cupons[codigo].r !== 'ok');
    const cuponsPendentes = listaCupons.filter((codigo) => !cupomFechado(cupons[codigo]));
    const itens = (Array.isArray(bruto.itens) ? bruto.itens : []).filter((item) => item && typeof item === 'object');
    const itensLidos = itens.filter((item) => item.nome);
    const itensSupremos = itensLidos.filter((item) => Number(item.r) === 6);
    const itensMitos = itensLidos.filter((item) => Number(item.r) === 5);

    const statusTexto = String(bruto.status || '').trim();
    const erro = String(bruto.erro || '');

    const parcial = /parcial|estado local/i.test(statusTexto + ' ' + (contagens.fonte || ''));

    let categoria = 'pendente';
    if (supremos.total > 0) categoria = 'boa';
    else if (temContagem) categoria = parcial ? 'parcial' : 'ruim';
    // a rede já tem 4 contas do Valor Idle: a conta não carrega (é diferente de falhar de verdade)
    else if (/limite de (rede|contas)|LIMITE DE CONTAS|j[áa] tem 4 contas/i.test(erro + ' ' + statusTexto)) categoria = 'limite';
    else if (/bloquead|n[ãa]o logou|n[ãa]o confirmada|falhou|erro/i.test(erro + ' ' + statusTexto)) categoria = 'falha';

    const correio = bruto.correio && typeof bruto.correio === 'object' ? bruto.correio : null;
    const baus = bruto.baus && typeof bruto.baus === 'object' ? bruto.baus : null;
    const criadoEm = Number(bruto.criadoEm || bruto.createdAt) || 0;
    const atualizadoEm = Number(bruto.atualizadoEm || bruto.updatedAt || criadoEm) || criadoEm;

    return {
      chave: uid || email,
      uid,
      email,
      pw: String(bruto.pw || ''),
      nick: String(bruto.nick || ''),
      categoria,
      limiteRede: categoria === 'limite' || bruto.limiteRede === true,
      statusTexto,
      erro,
      erroPerfil: String(bruto.erroPerfil || ''),
      divergencia: typeof bruto.divergencia === 'string' ? bruto.divergencia : '',
      fonte: contagens.fonte || '',
      miticos,
      supremos,
      cupons,
      cuponsTotal: listaCupons.length,
      cuponsOk,
      cuponsResolvidos,
      cuponsUsados,
      cuponsPendentes,
      cuponsEm: Number(bruto.cuponsEm) || 0,
      herois,
      heroisLidos,
      heroisComErro: herois.length - heroisLidos.length,
      itens,
      itensLidos,
      itensSupremos,
      itensMitos,
      inventario: Number(bruto.itensInventario) || 0,
      erroItens: String(bruto.erroItens || ''),
      itensPorHeroi: (() => {
        const mapa = new Map();
        for (const item of itensLidos) {
          const alvo = String(item.equipadoEm || '').split('·')[0].trim();
          if (!alvo) continue;
          if (!mapa.has(alvo)) mapa.set(alvo, []);
          mapa.get(alvo).push(item);
        }
        return mapa;
      })(),
      temContagem,
      correio,
      baus,
      correioBausEm: Number(bruto.correioBausEm) || 0,
      criadoEm,
      atualizadoEm,
    };
  }

  function normalizados() {
    return estado.registros.map(normalizar).filter(Boolean);
  }

  /* --------------------------- filtros --------------------------- */

  const SETE_DIAS = 7 * 24 * 60 * 60 * 1000;

  /** filtros de "o que já foi lido": é com eles que o usuário escolhe quem auditar de novo */
  function passaFiltroDados(registro) {
    const heroisEsperados = registro.miticos.herois + registro.supremos.herois;
    switch (estado.filtroDados) {
      case 'sem-itens':
        return registro.temContagem && registro.itensLidos.length === 0;
      case 'sem-herois':
        return heroisEsperados > 0 && registro.heroisLidos.length === 0;
      case 'nunca':
        return !registro.temContagem;
      case 'desatualizadas':
        return !!registro.atualizadoEm && Date.now() - registro.atualizadoEm > SETE_DIAS;
      case 'sem-uid':
        return !registro.uid;
      case 'sem-cupons':
        return registro.cuponsPendentes.length > 0;
      default:
        return true;
    }
  }

  /** heróis da conta que passam no filtro de raridade + potencial */
  function heroisNoFiltro(registro) {
    const minR = estado.filtroHeroiR === 'todos' ? 5 : Number(estado.filtroHeroiR);
    const minPot = Number(estado.filtroPot) || 0;
    return registro.heroisLidos.filter((heroi) => Number(heroi.r) >= minR && (!minPot || Number(heroi.potencial) > minPot));
  }

  function filtroDeHeroiLigado() {
    return estado.filtroHeroiR !== 'todos' || Number(estado.filtroPot) > 0;
  }

  function filtrar() {
    const busca = estado.busca.trim().toLowerCase();
    let lista = normalizados();

    if (estado.filtro !== 'todas') lista = lista.filter((registro) => registro.categoria === estado.filtro);
    if (estado.filtroDados !== 'todos') lista = lista.filter(passaFiltroDados);
    if (filtroDeHeroiLigado()) lista = lista.filter((registro) => heroisNoFiltro(registro).length > 0);

    if (busca) {
      lista = lista.filter((registro) =>
        [registro.nick, registro.email, registro.uid, ...registro.heroisLidos.map((heroi) => heroi.nome || '')]
          .join(' ')
          .toLowerCase()
          .includes(busca),
      );
    }

    const ordem = estado.ordem;
    return lista.sort((a, b) => {
      if (ordem === 'supremos') return b.supremos.total - a.supremos.total || b.miticos.total - a.miticos.total;
      if (ordem === 'miticos') return b.miticos.total - a.miticos.total;
      if (ordem === 'antigos') return a.atualizadoEm - b.atualizadoEm;
      if (ordem === 'nick') return (a.nick || a.email).localeCompare(b.nick || b.email, 'pt-BR');
      return b.atualizadoEm - a.atualizadoEm;
    });
  }

  function resumo(lista) {
    const soma = (campo) =>
      lista.reduce(
        (acc, registro) => ({
          itens: acc.itens + registro[campo].itens,
          herois: acc.herois + registro[campo].herois,
          total: acc.total + registro[campo].total,
        }),
        { itens: 0, herois: 0, total: 0 },
      );

    const boas = lista.filter((registro) => registro.categoria === 'boa').length;
    const ruins = lista.filter((registro) => registro.categoria === 'ruim').length;
    const pendentes = lista.filter((registro) => registro.categoria === 'pendente').length;
    const falhas = lista.filter((registro) => registro.categoria === 'falha').length;
    const limites = lista.filter((registro) => registro.categoria === 'limite').length;
    const comDados = boas + ruins;

    return {
      total: lista.length,
      boas,
      ruins,
      pendentes,
      falhas,
      limites,
      comDados,
      taxa: comDados ? (boas / comDados) * 100 : 0,
      miticos: soma('miticos'),
      supremos: soma('supremos'),
      heroisSupremos: lista.flatMap((registro) => registro.heroisLidos.filter((heroi) => Number(heroi.r) === 6)),
    };
  }

  /* --------------------------- render --------------------------- */

  function cartaoConta(rotulo, valor, dica, classe) {
    return h(
      'div',
      { class: 'audit-card' + (classe ? ' ' + classe : '') },
      h('b', { text: valor }),
      h('span', { text: rotulo }),
      dica ? h('small', { text: dica }) : null,
    );
  }

  function renderResumo(lista) {
    const dados = resumo(lista);
    const cartoes = [
      cartaoConta('contas no painel', fmtNum(dados.total)),
      cartaoConta('boas (≥1 supremo)', fmtNum(dados.boas), dados.comDados ? `${fmtNum(dados.comDados)} com veredito` : '', 'ok'),
      cartaoConta('ruins (sem supremo)', fmtNum(dados.ruins), '', ''),
      cartaoConta('taxa de supremo', dados.comDados ? dados.taxa.toFixed(1).replace('.', ',') + '%' : '—', '', 'accent'),
      cartaoConta('míticos', fmtNum(dados.miticos.total), `${fmtNum(dados.miticos.itens)} item(ns) · ${fmtNum(dados.miticos.herois)} herói(s)`),
      cartaoConta('supremos', fmtNum(dados.supremos.total), `${fmtNum(dados.supremos.itens)} item(ns) · ${fmtNum(dados.supremos.herois)} herói(s)`, 'accent'),
    ];

    if (dados.pendentes || dados.falhas) {
      cartoes.push(
        cartaoConta('sem veredito', fmtNum(dados.pendentes + dados.falhas), `${fmtNum(dados.pendentes)} em aberto · ${fmtNum(dados.falhas)} falhou`, 'muted'),
      );
    }
    if (dados.limites) {
      cartoes.push(cartaoConta('limite de rede', fmtNum(dados.limites), 'a rede já tem 4 contas', 'muted'));
    }

    el.stats.replaceChildren(...cartoes);

    const partes = [];
    if (estado.atualizadoEm) partes.push('salvo em ' + fmtData(estado.atualizadoEm));
    partes.push(
      lista.length === estado.registros.length
        ? `${fmtNum(estado.registros.length)} conta(s)`
        : `${fmtNum(lista.length)} de ${fmtNum(estado.registros.length)} conta(s)`,
    );

    const nomes = [...new Set(dados.heroisSupremos.map((heroi) => heroi.nome).filter(Boolean))];
    if (nomes.length) partes.push(`${nomes.length} herói(s) supremo(s): ${nomes.slice(0, 4).join(', ')}${nomes.length > 4 ? '…' : ''}`);

    el.subtitle.textContent = partes.join(' · ');
  }

  function selo(categoria) {
    return h('span', { class: 'audit-badge is-' + categoria, text: CATEGORIAS[categoria] || categoria });
  }

  function celulaContagem(contagem, registro) {
    // sem avaliação (ou só heróis lidos): zero mentiria, mostra o que se sabe
    if (!registro.temContagem) {
      return h('div', { class: 'audit-counts' }, h('b', { class: 'audit-muted', text: '—' }));
    }
    const detalhe =
      registro.categoria === 'parcial'
        ? `${fmtNum(contagem.herois)} herói(s) · itens não contados`
        : `${fmtNum(contagem.itens)} item(ns) · ${fmtNum(contagem.herois)} herói(s)`;
    return h('div', { class: 'audit-counts' }, h('b', { text: fmtNum(contagem.total) }), h('small', { text: detalhe }));
  }

  /* as mesmas abreviações que o jogo usa na tela do herói */
  const ATRIBUTOS_6 = [
    ['atk', 'ATQ', 'Ataque'],
    ['def', 'DEF', 'Defesa'],
    ['as', 'VAT', 'Vel. Ataque'],
    ['ms', 'VMO', 'Movimento'],
    ['crit', 'CRT', 'Crítico'],
    ['sup', 'SUP', 'Suporte'],
  ];

  /** os 6 atributos que o jogo mostra no detalhe do herói */
  function chipsAtributos(atributos) {
    if (!atributos) return null;
    const pecas = [];
    for (const [chave, curto, rotulo] of ATRIBUTOS_6) {
      const dado = atributos[chave];
      if (!dado) continue;
      const titulo =
        (dado.rotulo || rotulo) +
        (dado.principal ? ' · atributo principal da função' : '') +
        (dado.itens ? ' · itens: +' + fmtNum(dado.itens) : '');
      pecas.push(
        h(
          'span',
          { class: 'audit-atributo' + (dado.principal ? ' is-principal' : ''), title: titulo },
          h('i', { text: dado.curto || curto }),
          h('b', { text: dado.valor == null ? '—' : fmtNum(dado.valor) }),
          dado.itens ? h('small', { text: '+' + fmtNum(dado.itens) }) : null,
        ),
      );
    }
    return pecas.length ? h('div', { class: 'audit-atributos' }, ...pecas) : null;
  }

  function linhaHeroi(heroi, registro) {
    const equipados = registro && registro.itensPorHeroi ? registro.itensPorHeroi.get(heroi.nome) : null;
    const r = Number(heroi.r) || 0;
    const raridade = heroi.raridade || RARIDADE[r] || '—';
    const poder = heroi.poder || (heroi.poderNumero ? fmtNum(heroi.poderNumero) : '—');
    const potencial = heroi.potencial === null || heroi.potencial === undefined ? null : Number(heroi.potencial);

    return h(
      'div',
      { class: 'audit-hero' },
      h('span', { class: 'audit-hero-rar is-r' + r, text: raridade }),
      h('b', { class: 'audit-hero-nome', text: heroi.nome }),
      h('span', { class: 'audit-hero-poder', text: (heroi.poderAproximado ? '~' : '') + poder, title: 'Poder' }),
      potencial === null
        ? null
        : h(
            'span',
            { class: 'audit-hero-pot', title: 'Potencial' },
            h('span', { class: 'audit-pot-bar' }, h('i', { style: 'width:' + Math.max(3, Math.min(100, potencial)) + '%' })),
            h('small', { text: `${potencial} · ${heroi.potencialFaixa || ''}`.trim() }),
          ),
      equipados && equipados.length
        ? h('span', { class: 'audit-hero-itens', title: 'Itens míticos/supremos equipados', text: equipados.map((item) => item.nome).join(', ') })
        : null,
      chipsAtributos(heroi.atributos),
      heroi.erro ? h('span', { class: 'audit-hero-erro', text: heroi.erro }) : null,
    );
  }

  function linhaItem(item) {
    const r = Number(item.r) || 0;
    const detalhe = (item.linhas || []).map((linha) => linha.texto).filter(Boolean);
    return h(
      'div',
      { class: 'audit-item' },
      h('span', { class: 'audit-hero-rar is-r' + r, text: item.raridade || RARIDADE[r] || '—' }),
      /* o nome que o jogo mostra já costuma trazer o refino ("Espada +7"): só
         completa quando o texto não veio com ele */
      h('b', {
        class: 'audit-item-nome',
        text:
          (item.nome || 'item') +
          (item.refino && !new RegExp('\\+' + item.refino + '\\s*$').test(item.nome || '') ? ' +' + item.refino : ''),
      }),
      h('span', { class: 'audit-item-slot', text: item.slotNome || item.slot || '' }),
      detalhe.length ? h('span', { class: 'audit-item-linhas', text: detalhe.join(' · ') }) : null,
      item.equipadoEm ? h('span', { class: 'audit-item-eq', text: 'em ' + item.equipadoEm }) : null,
      item.fonte && item.fonte !== 'tooltip do jogo' ? h('span', { class: 'audit-hero-erro', text: item.fonte }) : null,
      item.linhasIncompletas ? h('span', { class: 'audit-hero-erro', title: 'Sem as regras do jogo só dá para ler os atributos fixos', text: 'efeitos de habilidade/ídolo não lidos' }) : null,
    );
  }

  function detalheConta(registro) {
    const blocos = [];

    if (registro.heroisLidos.length) {
      const supremos = registro.heroisLidos.filter((heroi) => Number(heroi.r) === 6);
      const miticos = registro.heroisLidos.filter((heroi) => Number(heroi.r) === 5);
      const semLeitura = registro.herois.filter((heroi) => !heroi.nome);

      blocos.push(
        h(
          'div',
          { class: 'audit-herois' },
          supremos.length
            ? h('div', { class: 'audit-herois-grupo' }, h('span', { class: 'audit-herois-titulo is-r6', text: `Supremos (${supremos.length})` }), supremos.map((h2) => linhaHeroi(h2, registro)))
            : null,
          miticos.length
            ? h('div', { class: 'audit-herois-grupo' }, h('span', { class: 'audit-herois-titulo is-r5', text: `Míticos (${miticos.length})` }), miticos.map((h2) => linhaHeroi(h2, registro)))
            : null,
          semLeitura.length
            ? h(
                'div',
                { class: 'audit-herois-grupo' },
                h('span', { class: 'audit-herois-titulo', text: `Sem leitura (${semLeitura.length})` }),
                semLeitura.map((heroi) =>
                  h(
                    'div',
                    { class: 'audit-hero' },
                    h('b', { class: 'audit-hero-nome', text: 'herói #' + (heroi.id ?? '?') }),
                    h('span', { class: 'audit-hero-erro', text: heroi.erro || 'card não encontrado' }),
                  ),
                ),
              )
            : null,
        ),
      );
    } else {
      blocos.push(
        h(
          'p',
          { class: 'audit-detail-vazio' },
          registro.temContagem
            ? 'Nenhum herói mítico ou supremo nesta conta.'
            : 'Sem avaliação: abra a conta no launcher para conferir no jogo.',
        ),
      );
    }

    if (registro.cuponsTotal) {
      blocos.push(
        h(
          'div',
          { class: 'audit-cupons' },
          h('span', {
            class: 'audit-herois-titulo',
            text:
              `Cupons (${registro.cuponsOk.length}/${registro.cuponsTotal} resgatados` +
              (registro.cuponsUsados.length ? ` · ${registro.cuponsUsados.length} já usado(s)/sem prêmio` : '') +
              ')' +
              (registro.cuponsPendentes.length ? ` — faltam ${registro.cuponsPendentes.length}` : ' — nada pendente') +
              (registro.cuponsEm ? ' · última rodada em ' + fmtData(registro.cuponsEm) : ''),
          }),
          h(
            'div',
            { class: 'audit-cupons-lista' },
            ...cuponsDaConfig().map((codigo) => {
              const dado = registro.cupons[codigo];
              const r = dado ? dado.r : 'pendente';
              const fechado = cupomFechado(dado);
              const rotulo = dado ? CUPOM_ROTULO[r] || r : 'ainda não tentado nesta conta';
              return h('span', {
                class: 'audit-cupom is-' + r + (fechado && r !== 'ok' ? ' is-fechado' : ''),
                title: rotulo + (dado && dado.msg ? ' — ' + dado.msg : '') + (dado && dado.em ? ' (' + fmtData(dado.em) + ')' : ''),
                text: (r === 'ok' ? '✓ ' : fechado || r === 'pendente' ? '· ' : '! ') + codigo,
              });
            }),
          ),
        ),
      );
    }

    if (registro.itensLidos.length) {
      blocos.push(
        h(
          'div',
          { class: 'audit-itens' },
          registro.itensSupremos.length
            ? h('span', { class: 'audit-herois-titulo is-r6', text: `Itens supremos (${registro.itensSupremos.length})` })
            : null,
          ...registro.itensSupremos.map(linhaItem),
          registro.itensMitos.length
            ? h('span', { class: 'audit-herois-titulo is-r5', text: `Itens míticos (${registro.itensMitos.length})` })
            : null,
          ...registro.itensMitos.map(linhaItem),
          h('span', { class: 'audit-itens-rodape', text: `Inventário com ${fmtNum(registro.inventario)} item(ns); lista apenas míticos e supremos.` }),
        ),
      );
    } else if (registro.erroItens) {
      blocos.push(h('p', { class: 'audit-detail-aviso', text: registro.erroItens }));
    }

    const avisos = [registro.erro, registro.erroPerfil ? 'perfil: ' + registro.erroPerfil : '', registro.divergencia ? 'divergência: ' + registro.divergencia : '']
      .filter(Boolean)
      .join(' · ');
    if (avisos) blocos.push(h('p', { class: 'audit-detail-aviso', text: avisos }));

    blocos.push(
      h(
        'div',
        { class: 'audit-detail-meta' },
        h('span', { text: 'uid ' + (registro.uid || '—') }),
        h('span', { text: 'criada ' + fmtData(registro.criadoEm) }),
        h('span', { text: 'atualizada ' + fmtData(registro.atualizadoEm) }),
        registro.fonte ? h('span', { text: 'fonte ' + registro.fonte }) : null,
      ),
    );

    if (registro.correio || registro.baus) {
      const c = registro.correio || {};
      const b = registro.baus || {};
      const raridades = Object.entries(b.raridades || {});
      blocos.push(
        h(
          'section',
          { class: 'audit-coleta' },
          h('b', { text: '📮 Correio e baús' }),
          h('small', {
            text:
              'última vez ' + fmtData(registro.correioBausEm) +
              (b.restantes != null ? ' · sobrou(aram) ' + b.restantes + ' baú(s) no painel' : ''),
          }),
          h('p', {
            text: c.cartas
              ? `${c.pegas || 0} de ${c.cartas} carta(s) pega(s)` + (c.pendentes ? ` · ${c.pendentes} ainda no correio` : ' · correio em ordem')
              : 'nenhuma carta no correio',
          }),
          (b.abertos || b.herois || raridades.length)
            ? h('p', {
                text:
                  `${b.abertos || 0} baú(s) aberto(s)` +
                  (b.herois ? ` · ${b.herois} herói(s) saíram dos baús` : '') +
                  (raridades.length ? ' · ' + raridades.map(([r, n]) => r + ' ×' + n).join(', ') : ''),
              })
            : null,
          b.nomes && b.nomes.length
            ? h('ul', { class: 'audit-coleta-nomes' }, ...b.nomes.slice(0, 8).map((nome) => h('li', { text: nome })))
            : null,
          b.parou || b.aviso
            ? h('p', {
                class: 'audit-detail-aviso',
                text: (b.parou ? 'parou: ' + b.parou : '') + (b.aviso ? (b.parou ? ' · ' : '') + b.aviso : ''),
              })
            : null,
          c.resumo && c.resumo.length
            ? h('ul', { class: 'audit-coleta-cartas' }, ...c.resumo.slice(0, 6).map((t) => h('li', { text: t })))
            : null,
        ),
      );
    }

    return h('div', { class: 'audit-detail' }, ...blocos);
  }

  function linhaConta(registro) {
    const expandido = estado.expandidos.has(registro.chave);

    const btnSenha = h('button', {
      class: 'audit-pw',
      type: 'button',
      title: 'Mostrar e copiar a senha',
      text: '••••••',
      onclick: (evento) => {
        const botao = evento.currentTarget;
        const visivel = botao.dataset.visivel === '1';
        botao.dataset.visivel = visivel ? '0' : '1';
        botao.textContent = visivel ? '••••••' : registro.pw || '(vazia)';
        if (!visivel) void copiar(registro.pw, 'senha copiada');
      },
    });

    const abaAberta = abaDaConta(registro);
    const rodando = abaAberta != null;
    const acoes = rodando
      ? [
          h('span', { class: 'audit-aba', text: 'aba ' + abaAberta, title: 'Aba do launcher rodando esta conta' }),
          h('button', {
            class: 'audit-act parar',
            type: 'button',
            title: 'Auditar os itens/heróis e fechar a aba desta conta',
            text: '■ Parar',
            dataset: { parar: registro.chave },
            onclick: () => pararConta(registro),
          }),
        ]
      : [
          h('button', {
            class: 'audit-act play',
            type: 'button',
            title: 'Abrir esta conta numa aba do launcher (preenche o login)',
            text: '▶ Abrir',
            dataset: { abrir: registro.chave },
            onclick: () => abrirConta(registro),
          }),
        ];

    const linhas = [
      h(
        'tr',
        { class: 'audit-row' + (rodando ? ' is-rodando' : ''), dataset: { chave: registro.chave } },
        h(
          'td',
          { class: 'audit-td-sel' },
          h('input', {
            type: 'checkbox',
            class: 'audit-sel',
            'aria-label': 'Selecionar ' + (registro.nick || registro.email),
            checked: estado.selecionados.has(registro.chave),
            onchange: (evento) => {
              if (evento.currentTarget.checked) estado.selecionados.add(registro.chave);
              else estado.selecionados.delete(registro.chave);
              atualizarSelecao();
            },
          }),
        ),
        h('td', { class: 'audit-cell-expand' },
          h('button', {
            class: 'audit-btn-expand',
            type: 'button',
            title: expandido ? 'Recolher' : 'Ver heróis',
            text: expandido ? '▾' : '▸',
            onclick: () => {
              if (expandido) estado.expandidos.delete(registro.chave);
              else estado.expandidos.add(registro.chave);
              render();
            },
          }),
        ),
        h(
          'td',
          { class: 'audit-cell-conta' },
          h('b', { text: registro.nick || '(sem nick)' }),
          h('small', { text: registro.email || '(sem e-mail salvo)' }),
          registro.correio || registro.baus
            ? h('span', {
                class: 'audit-coleta-tag' + (registro.baus && registro.baus.restantes ? ' is-faltando' : ''),
                title:
                  'última coleta ' + fmtData(registro.correioBausEm) +
                  ' · cartas ' + ((registro.correio && registro.correio.pegas) || 0) + '/' + ((registro.correio && registro.correio.cartas) || 0) +
                  ' · baús ' + ((registro.baus && registro.baus.abertos) || 0) +
                  (registro.baus && registro.baus.restantes != null ? ' · restam ' + registro.baus.restantes : ''),
                text:
                  '📮 ' + ((registro.correio && registro.correio.pegas) || 0) + '/' + ((registro.correio && registro.correio.cartas) || 0) +
                  ' · 🎁 ' + ((registro.baus && registro.baus.abertos) || 0),
              })
            : null,
          registro.cuponsTotal
            ? h('span', {
                class: 'audit-cupom-tag' + (registro.cuponsPendentes.length ? ' is-faltando' : ' is-completo'),
                title: registro.cuponsPendentes.length
                  ? 'Faltam: ' + registro.cuponsPendentes.join(', ')
                  : 'Nada pendente: todo cupom da lista já foi resgatado, já estava usado ou não vale mais nesta conta' +
                    (registro.cuponsUsados.length ? ' (' + registro.cuponsUsados.length + ' sem prêmio)' : ''),
                text:
                  '🎟 ' + registro.cuponsOk.length + '/' + registro.cuponsTotal +
                  (registro.cuponsUsados.length ? ' · ' + registro.cuponsUsados.length + ' usados' : ''),
              })
            : null,
        ),
        h('td', null, selo(registro.categoria)),
        h('td', null, celulaContagem(registro.miticos, registro)),
        h('td', null, celulaContagem(registro.supremos, registro)),
        h(
          'td',
          { class: 'audit-cell-herois' },
          registro.heroisLidos.length ? h('b', { text: registro.heroisLidos.length }) : h('span', { class: 'audit-muted', text: '—' }),
          registro.heroisComErro ? h('small', { text: registro.heroisComErro + ' sem leitura' }) : null,
        ),
        h('td', { class: 'audit-cell-data' }, h('small', { text: fmtData(registro.atualizadoEm) })),
        h(
          'td',
          { class: 'audit-cell-acoes' },
          ...acoes,
          btnSenha,
          h('button', {
            class: 'audit-act danger',
            type: 'button',
            title: 'Remover do painel (não apaga a conta no jogo)',
            text: '✕',
            onclick: () => removerConta(registro),
          }),
        ),
      ),
    ];

    if (expandido) {
      linhas.push(h('tr', { class: 'audit-row-detail' }, h('td', { colspan: '9' }, detalheConta(registro))));
    }

    return linhas;
  }

  const chavesListadas = () => filtrar().map((registro) => registro.chave);

  function atualizarSelecao() {
    const lista = chavesListadas();
    const escolhidas = lista.filter((chave) => estado.selecionados.has(chave)).length;

    if (el.selInfo) {
      const total = estado.selecionados.size;
      el.selInfo.textContent = total
        ? `${total} selecionada(s)` + (escolhidas !== total ? ` (${escolhidas} nesta lista)` : '')
        : 'nenhuma selecionada';
      el.selInfo.dataset.tem = total ? '1' : '0';
    }

    if (el.selTodas) {
      el.selTodas.checked = lista.length > 0 && escolhidas === lista.length;
      el.selTodas.indeterminate = escolhidas > 0 && escolhidas < lista.length;
      el.selTodas.disabled = lista.length === 0;
    }

    if (el.btnAuditar) {
      el.btnAuditar.disabled = estado.selecionados.size === 0 || !!estado.fila;
      el.btnAuditar.textContent = estado.fila
        ? '↻ auditando…'
        : `↻ Auditar ${estado.selecionados.size || ''} selecionada(s)`.replace('  ', ' ');
    }
    if (el.btnLimparSel) el.btnLimparSel.disabled = estado.selecionados.size === 0 || !!estado.fila;
    if (el.btnCorreioBaus) el.btnCorreioBaus.disabled = estado.selecionados.size === 0 || !!estado.fila;
    if (el.btnCupons) {
      el.btnCupons.disabled = estado.selecionados.size === 0 || !!estado.fila;
      const quantos = cuponsDaConfig().length;
      const escolhidas = estado.selecionados.size;
      el.btnCupons.textContent = `🎟 Resgatar cupons${escolhidas ? ' (' + escolhidas + ')' : ''} · lista com ${quantos}`;
      el.btnCupons.title = `Tenta nos selecionados só os cupons que ainda não foram resgatados (lista com ${quantos})`;
    }
    if (el.cuponsQtd) el.cuponsQtd.textContent = String(cuponsDaConfig().length);
    if (el.btnCancelarFila) {
      el.btnCancelarFila.hidden = !estado.fila;
      const parando = !!(estado.fila && estado.fila.cancelar);
      el.btnCancelarFila.disabled = parando;
      el.btnCancelarFila.textContent = parando ? '■ parando…' : '■ Parar fila';
    }
    if (el.filaStatus) {
      el.filaStatus.textContent = estado.fila
        ? `${estado.fila.acao === 'cupons' ? 'resgatando' : estado.fila.acao === 'correio_baus' ? 'coletando correio e abrindo baús' : 'auditando'} ${estado.fila.passo}/${estado.fila.total}` +
          (estado.fila.paralelas > 1 ? ` (${estado.fila.ativas} em paralelo)` : '') +
          `: ${[...estado.fila.atual].join(', ')}` +
          (estado.fila.falhas ? ` · ${estado.fila.falhas} falha(s)` : '') +
          (estado.fila.limites ? ` · ${estado.fila.limites} com limite de rede` : '') +
          (estado.fila.cancelar ? ` · parando${estado.fila.ativas ? ` (${estado.fila.ativas} conta(s) terminando)` : ''}…` : '')
        : estado.filaResumo || '';
      el.filaStatus.dataset.ativo = estado.fila ? '1' : '0';
    }
  }

  function render() {
    const lista = filtrar();
    renderResumo(lista);
    el.rows.replaceChildren(...lista.flatMap(linhaConta));
    el.table.hidden = lista.length === 0;
    el.empty.hidden = lista.length > 0;

    if (!lista.length) {
      el.empty.textContent = estado.registros.length
        ? 'Nenhuma conta bate com esses filtros.'
        : 'Nada por aqui ainda. Clique em “Importar JSON” com o arquivo exportado pelo auditor, ou em “Puxar das abas” com o jogo aberto no launcher.';
    }

    atualizarSelecao();
  }

  /* --------------------------- ações --------------------------- */

  async function copiar(texto, aviso) {
    if (!texto) return toast('Nada para copiar', 'erro');
    try {
      await navigator.clipboard.writeText(texto);
      toast(aviso || 'copiado');
    } catch (_) {
      toast('Não consegui copiar', 'erro');
    }
  }

  function visaoAtual() {
    return document.body.dataset.view === 'audit' ? 'audit' : 'grid';
  }

  function trocarVisao(destino) {
    const alvo = destino === 'audit' ? 'audit' : 'grid';
    document.body.dataset.view = alvo;
    auditView.hidden = alvo !== 'audit';
    btnAudit.classList.toggle('is-active', alvo === 'audit');
    btnAudit.setAttribute('aria-pressed', alvo === 'audit' ? 'true' : 'false');

    if (alvo === 'audit') {
      void carregar();
      acompanharAuditor(true);
      el.search?.focus();
    } else {
      acompanharAuditor(false);
      window.dispatchEvent(new Event('resize')); // a grade volta a ter tamanho: recalcula divisórias
    }
  }

  /** getURL() estoura se a aba ainda não emitiu dom-ready; aqui isso vira string vazia */
  function urlDaAba(webview) {
    try {
      return (webview && webview.getURL && webview.getURL()) || '';
    } catch (_) {
      return '';
    }
  }

  function webviewAlvo() {
    const pane = painelAlvo();
    return pane && pane._webview ? pane._webview : null;
  }

  /** conversa com o auditor injetado na aba em foco */
  async function estadoDoAuditor() {
    const webview = webviewAlvo();
    if (!webview) return null;
    try {
      return await webview.executeJavaScript('(window.__viAuditor && window.__viAuditor.estado()) || null', true);
    } catch (_) {
      return null;
    }
  }

  async function comandarAuditor(acao, parametro) {
    const webview = webviewAlvo();
    if (!webview) {
      toast('Abra pelo menos uma conta na grade primeiro', 'erro');
      return null;
    }
    const codigo =
      acao === 'iniciar'
        ? `(() => (window.__viAuditor ? window.__viAuditor.iniciar(${Number(parametro) || 4}) : 'sem auditor'))()`
        : `(() => (window.__viAuditor ? window.__viAuditor.parar() : 'sem auditor'))()`;
    try {
      const resposta = await webview.executeJavaScript(codigo, true);
      if (resposta === 'sem auditor') toast('Essa aba não tem o auditor — abra o Valor Idle nela', 'erro');
      return resposta;
    } catch (err) {
      toast('Não consegui falar com a aba: ' + err.message, 'erro');
      return null;
    }
  }

  function pintarStatus(estado) {
    if (!el.status) return;
    if (!estado) {
      el.status.textContent = 'auditor não encontrado na aba em foco — abra valoridle.com.br nela';
      el.status.dataset.ativo = '0';
      return;
    }
    const partes = [estado.ativo ? `maratona ${estado.passo + 1}/${estado.total}` : `parada (${estado.passo}/${estado.total})`];
    partes.push(estado.logado ? 'logado' : 'sem sessão');
    if (estado.intervalo) partes.push(`intervalo ${estado.intervalo}s`);
    const ultima = (estado.log || [])[0];
    if (ultima) partes.push(ultima);
    el.status.textContent = partes.join(' · ');
    el.status.dataset.ativo = estado.ativo ? '1' : '0';
  }

  let timerStatus = 0;
  function acompanharAuditor(ligado) {
    if (timerStatus) {
      clearInterval(timerStatus);
      timerStatus = 0;
    }
    if (!ligado) return;
    const tick = async () => pintarStatus(await estadoDoAuditor());
    void tick();
    timerStatus = setInterval(tick, 2500);
  }

  /* ---------------- abas do launcher ocupadas por conta ---------------- */

  function contasEmUso() {
    const mapa = typeof config === 'object' && config && config.contasEmUso ? config.contasEmUso : {};
    return mapa && typeof mapa === 'object' ? mapa : {};
  }

  function abaDaConta(registro) {
    const mapa = contasEmUso();
    for (const [aba, dados] of Object.entries(mapa)) {
      if (!dados) continue;
      if (registro.uid && dados.uid === registro.uid) return Number(aba);
      if (!registro.uid && dados.email && dados.email === registro.email) return Number(aba);
    }
    return null;
  }

  let filaContasEmUso = Promise.resolve();
  /**
   * Altera `contasEmUso` uma operação de cada vez: com contas em paralelo, duas
   * gravações liam o mesmo mapa antigo e a última apagava a marcação da outra.
   */
  function alterarContasEmUso(mutador) {
    const vez = filaContasEmUso.then(async () => {
      const mapa = { ...contasEmUso() };
      const proximo = mutador(mapa) || mapa;
      config = await window.launcher.setConfig({ contasEmUso: proximo });
      return contasEmUso();
    });
    filaContasEmUso = vez.catch((err) => {
      console.warn('[auditoria] contasEmUso não gravou:', err && err.message);
    });
    return vez;
  }

  async function gravarContasEmUso(proximo) {
    return alterarContasEmUso(() => ({ ...proximo }));
  }

  async function marcarAba(aba, registro) {
    return alterarContasEmUso((mapa) => {
      mapa[String(aba)] = { uid: registro.uid || '', email: registro.email || '', nick: registro.nick || '', desde: Date.now() };
      return mapa;
    });
  }

  async function liberarAba(aba) {
    return alterarContasEmUso((mapa) => {
      delete mapa[String(aba)];
      return mapa;
    });
  }

  /** primeira aba aberta que não está rodando nenhuma conta (nem reservada por outra) */
  function abaSemConta(ignorar = new Set()) {
    const grade = window.__viGrade;
    const mapa = contasEmUso();
    const abertas = grade?.contasAbertas?.() || [];
    const ocupadas = new Set([...Object.keys(mapa), ...estado.reservadas, ...(ignorar || [])].map(String));
    // o config pode listar uma aba que acabou de ser fechada na grade; essa não serve
    return abertas.find((id) => !ocupadas.has(String(id)) && (!grade?.panePorId || !!grade.panePorId(id))) ?? null;
  }

  let filaReserva = Promise.resolve();
  /**
   * Reserva uma aba para uma conta: usa uma livre ou cria uma nova. A reserva é
   * marcada na hora (antes de qualquer await) para que duas contas em paralelo
   * não peguem a mesma aba; a fila também impede que outra conta pegue a aba
   * recém-criada antes de ela ser marcada como reservada.
   */
  function reservarAba(ignorar) {
    const vez = filaReserva.then(() => reservarAbaAgora(ignorar));
    filaReserva = vez.catch(() => {});
    return vez;
  }

  async function reservarAbaAgora(ignorar) {
    const grade = window.__viGrade;
    if (!grade) throw new Error('a grade do launcher não respondeu');
    const livre = abaSemConta(ignorar);
    if (livre != null) {
      estado.reservadas.add(String(livre));
      return livre;
    }
    const nova = await grade.criarAba();
    estado.reservadas.add(String(nova));
    return nova;
  }

  function liberarReserva(aba) {
    estado.reservadas.delete(String(aba));
  }

  function painelAlvo() {
    const panes = [...document.querySelectorAll('#grid .pane')];
    if (!panes.length) return null;
    const focado = typeof lastFocusedAccountId === 'number' ? lastFocusedAccountId : null;
    return panes.find((pane) => Number(pane.dataset.account) === focado) || panes[0];
  }

  /** abre a conta numa aba só dela (o play do painel) */
  async function abrirConta(registro) {
    const grade = window.__viGrade;
    if (!grade) return toast('A grade do launcher não respondeu', 'erro');

    let jaRodando = abaDaConta(registro);
    if (jaRodando != null && !grade.panePorId(jaRodando)) {
      await liberarAba(jaRodando); // mapeamento velho, a aba não existe mais
      jaRodando = null;
    }
    if (jaRodando != null) {
      trocarVisao('grid');
      return toast(`${registro.nick || registro.email} já está na aba ${jaRodando}`);
    }

    const aba = await reservarAba();
    const pane = grade.panePorId(aba);
    if (!pane?._webview) {
      liberarReserva(aba);
      return toast('Não consegui preparar a aba ' + aba, 'erro');
    }

    pane._pendingLogin = null;
    pane._loginCreds = null;
    try {
      await zerarAba(pane._webview, aba); // sem isso a aba reabre a conta que estava nela antes
    } catch (err) {
      liberarReserva(aba);
      return toast(err.message, 'erro');
    }

    pane._pendingLogin = { email: registro.email, pw: registro.pw };
    if (pane._urlInput) pane._urlInput.value = URL_JOGO;
    pane._hardFeito = false;
    pane._webview.src = URL_JOGO;
    pane._showWebview?.();

    await marcarAba(aba, registro);

    const accountUrls = { ...((typeof config === 'object' && config && config.accountUrls) || {}) };
    accountUrls[String(aba)] = URL_JOGO;
    try {
      config = await window.launcher.setConfig({ accountUrls, lastUrl: URL_JOGO });
    } catch (_) {}

    render();
    trocarVisao('grid');
    toast(`${registro.nick || registro.email} na aba ${aba}${registro.pw ? ' · login preenchido' : ''}`);
  }

  /** abas com trabalho em andamento — é por elas que o "Parar fila" pede para largar */
  const abasTrabalhando = new Set();
  /** ids das abas que a fila está usando agora (o "Parar fila" fecha todas na hora) */
  const abasDaFila = new Set();
  const MSG_PARADA = 'fila parada pelo painel';

  /** corre a espera contra o "Parar fila": ao parar, qualquer await da conta solta na hora */
  function ouParada(promessa) {
    const fila = estado.fila;
    if (!fila || !fila.abortar) return promessa;
    if (fila.cancelar) return Promise.reject(new Error(MSG_PARADA));
    return Promise.race([promessa, fila.abortar.then(() => { throw new Error(MSG_PARADA); })]);
  }

  /** audita a conta e fecha a aba dela (o parar do painel) */
  async function pararConta(registro) {
    const rotulo = registro.nick || registro.email || 'conta';
    const grade = window.__viGrade;
    const aba = abaDaConta(registro);
    if (aba == null || !grade) return toast('Essa conta não está aberta em nenhuma aba', 'erro');

    const botao = el.rows.querySelector(`[data-parar="${registro.chave}"]`);
    if (botao) {
      botao.disabled = true;
      botao.textContent = 'auditando…';
    }
    toast(`Auditando ${rotulo} antes de fechar a aba ${aba}…`);

    let ficha = null;
    const webview = grade.webviewDaConta?.(aba);
    if (webview) {
      try {
        ficha = await webview.executeJavaScript(
          '(window.__viAuditor && window.__viAuditor.auditarAgora) ? window.__viAuditor.auditarAgora() : null',
          true,
        );
      } catch (err) {
        console.warn('[auditoria] auditoria final falhou:', err && err.message);
      }
    }

    let gravou = false;
    if (ficha && !ficha.erro && (ficha.contagens || ficha.herois || ficha.itens)) {
      try {
        await window.launcher.viMerge([ficha]);
        gravou = true;
        estado.expandidos.add(registro.chave);
      } catch (err) {
        console.warn('[auditoria] não consegui gravar a auditoria final:', err && err.message);
      }
    }

    const fechou = await grade.fecharAba(aba);
    await liberarAba(aba);
    await carregar({ dasAbas: false });

    if (!fechou) return toast(`Não achei a aba ${aba} para fechar`, 'erro');
    if (gravou) return toast(`Aba ${aba} fechada · ${rotulo} reauditada (${ficha.itens ? ficha.itens.length + ' item(ns) lido(s)' : 'sem itens lidos'})`);
    toast(`Aba ${aba} fechada · sem auditoria final${ficha && ficha.erro ? ': ' + ficha.erro : ' (a aba não tem o auditor)'}`, 'erro');
  }


  /* ---------------- histórico das rodadas ---------------- */

  /** 8 min 12 s · 45 s · 1,2 s */
  function fmtDuracao(ms) {
    const total = Math.max(0, Math.round(Number(ms) || 0));
    if (total < 1000) return total + ' ms';
    const s = total / 1000;
    if (s < 60) return (s < 10 ? s.toFixed(1).replace('.', ',') : Math.round(s)) + ' s';
    const min = Math.floor(s / 60);
    const resto = Math.round(s % 60);
    if (min < 60) return min + ' min' + (resto ? ' ' + resto + ' s' : '');
    return Math.floor(min / 60) + ' h ' + (min % 60) + ' min';
  }

  async function carregarHistorico() {
    try {
      const dados = await window.launcher.histGet();
      estado.historico = Array.isArray(dados && dados.execucoes) ? dados.execucoes : [];
    } catch (err) {
      console.warn('[auditoria] histórico não carregou:', err && err.message);
      estado.historico = [];
    }
    renderHistorico();
  }

  async function gravarHistorico(id, dados) {
    if (!id) return null;
    try {
      return await window.launcher.histAtualizar(id, dados);
    } catch (err) {
      console.warn('[auditoria] histórico não gravou:', err && err.message);
      return null;
    }
  }

  /** o que a rodada encontrou, em uma linha */
  function resumoDaRodada(exec) {
    const partes = [];
    partes.push(exec.total + ' conta(s)');
    if (exec.duracao) partes.push(fmtDuracao(exec.duracao));
    partes.push(exec.ok + ' ok');
    if (exec.falhas) partes.push(exec.falhas + ' com problema');
    if (exec.paralelas > 1) partes.push(exec.paralelas + ' abas ao mesmo tempo');
    if (exec.cancelada) partes.push('cancelada');
    if (exec.emAndamento) partes.push('em andamento');
    return partes.join(' · ');
  }

  function textoDiagnostico(exec, conta) {
    const linhas = [];
    linhas.push(`rodada ${exec.tipo} · ${exec.quando} · ${resumoDaRodada(exec)}`);
    if (exec.observacoes) linhas.push('resumo: ' + exec.observacoes);
    if (!conta) {
      for (const c of exec.contas || []) {
        linhas.push('');
        linhas.push(linhasDoDiagnostico(c).join('\n'));
      }
      return linhas.join('\n');
    }
    linhas.push('');
    linhas.push(linhasDoDiagnostico(conta).join('\n'));
    return linhas.join('\n');
  }

  function linhasDoDiagnostico(conta) {
    const linhas = [];
    linhas.push(`── ${conta.nick || conta.email} (aba ${conta.aba ?? '—'})`);
    // ok + erro = a leitura da conta deu certo, mas a coleta de correio/baús não terminou: não é "falha"
    const parcial = conta.ok && !!conta.erro;
    const estadoTxt = conta.ok ? (parcial ? 'ok na leitura · COLETA INCOMPLETA' : 'ok') : 'FALHOU';
    const faseTxt = conta.fase ? (conta.ok ? ' · última fase: ' : ' · parou em: ') + conta.fase : '';
    linhas.push(`resultado: ${estadoTxt} em ${fmtDuracao(conta.duracao)}${faseTxt}`);
    if (conta.resultado) linhas.push('encontrado: ' + conta.resultado);
    if (conta.achou) linhas.push('números: ' + JSON.stringify(conta.achou));
    if (conta.erro) linhas.push((parcial ? 'coleta não terminou: ' : 'erro: ') + conta.erro);
    if (conta.log && conta.log.length) {
      linhas.push('logs da aba:');
      linhas.push(...conta.log.map((l) => '  ' + l));
    }
    return linhas;
  }

  function linhaDaContaNoHistorico(exec, conta) {
    const detalhes = [];
    if (conta.resultado) detalhes.push(conta.resultado);
    if (conta.erro) detalhes.push(conta.erro);
    if (conta.achou && conta.achou.supremos != null) {
      detalhes.push(`supremos ${conta.achou.supremos} · míticos ${conta.achou.miticos} · ${conta.achou.itens} item(ns) lido(s)`);
    }
    return h(
      'div',
      { class: 'audit-hist-conta' + (!conta.ok ? ' is-falha' : conta.erro ? ' is-aviso' : '') },
      h('span', { class: 'audit-hist-marca', text: !conta.ok ? '✕' : conta.erro ? '⚠' : '✓', title: conta.ok && conta.erro ? 'A conta foi lida, mas a coleta de correio/baús não terminou' : '' }),
      h('b', { class: 'audit-hist-nick', text: conta.nick || conta.email || conta.chave || '(conta)' }),
      h('span', { class: 'audit-hist-tempo', text: fmtDuracao(conta.duracao) }),
      h('span', { class: 'audit-hist-detalhe', text: detalhes.join(' — ') }),
      h('button', { class: 'btn-mini', type: 'button', title: 'Copiar o diagnóstico desta conta (erro + logs)', text: '⧉', onclick: () => void copiar(textoDiagnostico(exec, conta), 'diagnóstico copiado') }),
      conta.erro && conta.log && conta.log.length
        ? h('pre', { class: 'audit-hist-log', text: conta.log.slice(-12).join('\n') })
        : null,
    );
  }

  function cartaoDaRodada(exec) {
    const aberto = estado.histAbertos.has(exec.id);
    return h(
      'div',
      { class: 'audit-hist-card' + (exec.falhas ? ' tem-falha' : '') + (exec.emAndamento ? ' is-rodando' : '') },
      h(
        'button',
        {
          class: 'audit-hist-cabec',
          type: 'button',
          onclick: () => {
            if (estado.histAbertos.has(exec.id)) estado.histAbertos.delete(exec.id);
            else estado.histAbertos.add(exec.id);
            renderHistorico();
          },
        },
        h('span', { class: 'audit-hist-seta', text: aberto ? '▾' : '▸' }),
        h('b', { text: (exec.tipo === 'cupons' ? '🎟 ' : '↻ ') + (exec.oQue || 'Rodada') }),
        h('span', { class: 'audit-hist-quando', text: exec.quando }),
        h('span', { class: 'audit-hist-resumo' + (exec.falhas ? ' is-ruim' : ' is-ok'), text: resumoDaRodada(exec) }),
      ),
      aberto
        ? h(
            'div',
            { class: 'audit-hist-corpo' },
            ...(exec.contas || []).map((conta) => linhaDaContaNoHistorico(exec, conta)),
            h(
              'div',
              { class: 'audit-hist-acoes' },
              h('button', { class: 'btn-mini', type: 'button', text: '⧉ copiar tudo', onclick: () => void copiar(textoDiagnostico(exec), 'diagnóstico da rodada copiado') }),
            ),
          )
        : null,
    );
  }

  function renderHistorico() {
    if (el.histQtd) el.histQtd.textContent = String(estado.historico.length);
    if (!el.histLista) return;
    if (!estado.historico.length) {
      el.histLista.replaceChildren(
        h('p', { class: 'audit-hist-vazio', text: 'Nenhuma rodada registrada ainda. Rode “Auditar selecionadas” ou “Resgatar cupons” que o histórico aparece aqui — com tempo, resultado e os logs de quem falhou.' }),
      );
      return;
    }
    el.histLista.replaceChildren(...estado.historico.slice(0, 25).map(cartaoDaRodada));
  }

  /* ---------------- fila: auditar em massa o que foi selecionado ---------------- */

  const espera = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  /** intervalo entre as leituras do save até ele parar de mudar (os testes encurtam) */
  const leituraEstavelMs = () => Number(window.__viLeituraEstavelMs) || 2500;

  /**
   * Espera a conta entrar no jogo. O jogo não expõe API em window (não existe
   * `window.__VI`: conferi na página e no bundle), então a sessão é lida do próprio
   * save do jogo em localStorage, pela função `sessao()` do auditor injetado.
   */
  const SONDAS_SESSAO = [
    '(window.__viAuditor && window.__viAuditor.sessao) ? window.__viAuditor.sessao() : null',
    // reserva: alguns clientes antigos expunham __VI — se voltar a existir, também serve;
    // conta de prévia local (uid "local") não é conta de verdade e nunca vale como sessão
    '(function () { var V = window.__VI; if (!V || !V.ACCT) return null; var A = V.ACCT(); var u = A && A.user; if (!u || !u.uid) return null; if (String(u.uid) === "local" || u.provider === "local" || A.mode === "local") return null; return { uid: u.uid }; })()',
  ];

  /**
   * A parede do jogo quando a rede já tem 4 contas: "LIMITE DE CONTAS NESTA REDE" (com o
   * enganoso "Não deu para carregar seu progresso agora" junto). O auditor lê melhor,
   * mas isto funciona mesmo antes dele carregar.
   */
  const SONDA_LIMITE = `(() => {
    if (window.__viAuditor && window.__viAuditor.limiteDeRede) return window.__viAuditor.limiteDeRede();
    const texto = document.body ? String(document.body.innerText || document.body.textContent || '') : '';
    if (!/LIMITE DE CONTAS/i.test(texto)) return '';
    const titulo = /LIMITE DE CONTAS[^\n]*/i.exec(texto);
    return 'limite de rede: ' + (titulo ? titulo[0].trim() : 'LIMITE DE CONTAS NESTA REDE');
  })()`;

  /** motivo do bloqueio de rede na aba, ou '' quando está tudo normal */
  async function limiteNaAba(webview) {
    try {
      return (await webview.executeJavaScript(SONDA_LIMITE, true)) || '';
    } catch (_) {
      return '';
    }
  }

  // login enviado cedo demais cria uma conta de prévia local (uid "local"), que também deixa save
  const idDeContaReal = (uid) => !!uid && String(uid) !== 'local';

  async function sessaoDa(webview) {
    for (const sonda of SONDAS_SESSAO) {
      try {
        const achado = await webview.executeJavaScript(`(${sonda})`, true);
        if (achado && idDeContaReal(achado.uid)) return achado;
      } catch (_) {}
    }
    return null;
  }

  async function esperarLogin(webview, uidEsperado, limiteMs) {
    const inicio = Date.now();
    let visto = null;
    let voltas = 0;
    while (Date.now() - inicio < limiteMs) {
      if (estado.fila && estado.fila.cancelar) throw new Error(MSG_PARADA);
      voltas += 1;
      const sessao = await sessaoDa(webview);
      // save de prévia local (uid "local") não conta como login: espera a conta de verdade
      visto = sessao && idDeContaReal(sessao.uid) ? sessao : visto;
      if (visto && (!uidEsperado || visto.uid === uidEsperado)) return visto.uid;
      // não logou e a tela é a parede "LIMITE DE CONTAS NESTA REDE": nem espera o tempo todo
      if (!visto && voltas % 2 === 1) {
        const travada = await limiteNaAba(webview);
        if (travada) throw new Error(travada);
      }
      await espera(1200);
    }
    // logou com outra conta da esperada: devolve o que existe para o chamador decidir
    return visto && idDeContaReal(visto.uid) ? visto.uid : null;
  }

  /** uma leitura do save da conta pedida (uid) — sem uid, o save mais recente da aba */
  async function lerUmaVez(webview, uid) {
    const ficha = await webview.executeJavaScript(
      '(window.__viAuditor && window.__viAuditor.auditarAgora) ? window.__viAuditor.auditarAgora(' + JSON.stringify(uid || '') + ') : null',
      true,
    );
    if (!ficha || ficha.codigo === 'sem-save') return null;
    if (ficha.erro) throw new Error(ficha.erro);
    if (uid && ficha.uid !== uid) throw new Error('o save lido não pertence à conta solicitada');
    return ficha;
  }

  const assinaturaDaFicha = (f) => [f.uid, f.heroisTotal, f.itensInventario, (f.herois || []).length, (f.itens || []).length, f.salvoEm].join('|');

  /**
   * Lê os heróis e itens da conta. Logo depois do login o jogo ainda está trazendo o
   * progresso do servidor e regravando o save, então uma leitura só pegava a conta pela
   * metade. Lê de novo até duas leituras seguidas darem o mesmo resultado (até ~20 s).
   */
  async function lerContaDaAba(webview, uid) {
    let ficha = await lerUmaVez(webview, uid);
    for (let volta = 0; volta < 8; volta += 1) {
      await espera(leituraEstavelMs());
      const nova = await lerUmaVez(webview, uid);
      const igual = nova && ficha && assinaturaDaFicha(nova) === assinaturaDaFicha(ficha);
      ficha = nova;
      if (igual) break;
    }
    if (!ficha) throw new Error('a aba não disponibilizou o save da conta a tempo');
    return ficha;
  }

  /**
   * Abre (ou reaproveita) a aba da conta, entra no jogo e espera o login. Depois
   * entrega a webview para o trabalho pedido (auditar, resgatar cupons…) e, se for
   * o caso, fecha a aba. A reserva é liberada mesmo quando algo falha.
   */
  /** guarda as últimas mensagens da aba (jogo + auditor) para o histórico */
  function capturarConsole(webview, diag) {
    const aoLogar = (evento) => {
      const texto = String((evento && (evento.message || evento.text)) || '').trim();
      if (!texto) return;
      const nivel = (evento && (evento.level || evento.severity)) || 'log';
      diag.log.push('[' + nivel + '] ' + texto);
      if (diag.log.length > 80) diag.log.shift();
    };
    try {
      webview.addEventListener('console-message', aoLogar);
    } catch (_) {}
    return {
      remover() {
        try {
          webview.removeEventListener('console-message', aoLogar);
        } catch (_) {}
      },
    };
  }

  /** anota em que fase a conta está (aparece no histórico quando falha) */
  function fase(diag, qual) {
    if (diag) diag.fase = qual;
  }

  /**
   * Deixa a aba sem conta nenhuma: sai da página (o jogo grava o save ao sair, então
   * isso vem antes) e apaga o armazenamento da partição dela (save, token, sessão).
   */
  async function zerarAba(webview, aba) {
    try {
      if (urlDaAba(webview)) {
        webview.src = 'about:blank';
        await espera(600);
      }
    } catch (_) {}
    try {
      if (await window.launcher.clearAccount(Number(aba)) !== true) throw new Error('limpeza não confirmada');
    } catch (err) {
      throw new Error('não consegui limpar a sessão antiga da aba ' + aba + '; login não iniciado', { cause: err });
    }
  }

  // Procura o save pela identidade, sem navegar nem limpar abas abertas pelo usuário.
  async function localizarSaveDaConta(grade, uid, ocupadas) {
    let encontrada = null;
    for (const id of grade.contasAbertas()) {
      const aba = Number(id);
      const webview = grade.panePorId(aba)?._webview;
      if (!webview || !/valoridle\.com\.br/.test(urlDaAba(webview))) continue;
      let temSave;
      try { temSave = await webview.executeJavaScript(SONDAS_SESSAO[0], true); } catch (_) { continue; }
      if (!temSave?.uid || !idDeContaReal(temSave.uid)) continue;
      ocupadas.add(aba);
      if (!uid || encontrada != null) continue;
      let salvo = temSave;
      if (salvo.uid !== uid) {
        try {
          salvo = await webview.executeJavaScript(
            `window.__viAuditor?.sessao(${JSON.stringify(uid)}) || null`, true,
          );
        } catch (_) { continue; }
      }
      if (salvo?.uid === uid && !estado.reservadas.has(String(aba)) && !abasDaFila.has(aba) && !abasTrabalhando.has(webview)) {
        encontrada = aba;
      }
    }
    return encontrada;
  }

  async function comContaAberta(registro, { fecharAba: deveFechar, avisar, diag, exigirUid, reusarSave }, trabalho) {
    fase(diag, 'preparando');
    if (exigirUid && (typeof registro.uid !== 'string' || !registro.uid.trim())) throw new Error('UID esperado ausente; operação bloqueada');
    const grade = window.__viGrade;
    if (!grade) throw new Error('a grade do launcher não respondeu');

    const ocupadas = new Set();
    const salva = reusarSave ? await ouParada(localizarSaveDaConta(grade, registro.uid, ocupadas)) : null;
    const reusou = salva != null && !estado.reservadas.has(String(salva)) && !abasDaFila.has(salva);
    let aba = reusou ? salva : (reusarSave ? null : abaDaConta(registro));
    if (aba != null && !grade.panePorId(aba)) aba = null;
    let reservou = false;
    const emprestada = reusou && aba != null;
    if (emprestada) {
      estado.reservadas.add(String(aba));
      reservou = true;
    } else if (aba == null) {
      if (reusarSave && (!registro.email || !registro.pw)) {
        throw new Error('não há save desta conta nas abas abertas; cadastre e-mail e senha ou entre no jogo primeiro');
      }
      aba = await reservarAba(ocupadas);
      reservou = true;
    }

    let captura = null;
    let webview = null;
    try {
      // a aba pode ter acabado de ser criada/reajustada pela grade: espera o painel existir
      let pane = grade.panePorId(aba);
      for (let volta = 0; !pane && volta < 8; volta += 1) {
        await espera(100);
        pane = grade.panePorId(aba);
      }
      if (!pane) throw new Error('não consegui preparar a aba ' + aba);
      webview = pane._webview;
      if (!webview) throw new Error('a aba ' + aba + ' não tem navegador');
      abasTrabalhando.add(webview);
      if (!emprestada) abasDaFila.add(Number(aba));
      if (diag) {
        diag.aba = aba;
        captura = capturarConsole(webview, diag);
      }
      if (emprestada) {
        fase(diag, 'lendo save na aba aberta');
        return await ouParada(trabalho(webview, aba, registro.uid));
      }

      // aba reaproveitada (ou recriada com o mesmo número): a partição persist:account-N ainda
      // guarda o save e a sessão da conta anterior, e o jogo entra sozinho nela — a fila lia a
      // mesma conta de novo. Zera a partição antes de pôr a conta nova.
      if (reservou) await ouParada(zerarAba(webview, aba));
      const precisaNavegar = reservou || !/valoridle\.com\.br/.test(urlDaAba(webview));
      pane._pendingLogin = { email: registro.email, pw: registro.pw };
      if (pane._urlInput) pane._urlInput.value = URL_JOGO;
      if (precisaNavegar) {
        pane._hardFeito = false;
        webview.src = URL_JOGO;
        pane._showWebview?.();
      } else {
        injetarLogin(pane); // já está no jogo: preenche o login na hora
      }
      await marcarAba(aba, registro);

      fase(diag, 'login');
      const uid = await ouParada(esperarLogin(webview, registro.uid, precisaNavegar ? 70000 : 30000));
      if (!uid) throw new Error('a conta não logou a tempo (aba ' + aba + ')');
      if (registro.uid && uid !== registro.uid) {
        // ler e gravar seria auditar a conta errada (e marcar esta como feita): para aqui
        avisar?.(`atenção: a aba ${aba} logou como ${String(uid).slice(0, 8)}…, não ${String(registro.uid).slice(0, 8)}…`);
        throw new Error(`a aba ${aba} entrou em outra conta (${String(uid).slice(0, 8)}…), não nesta`);
      }

      fase(diag, 'lendo');
      const ficha = await ouParada(trabalho(webview, aba, uid));

      if (deveFechar) fase(diag, 'fechando');
      return ficha;
    } catch (err) {
      // falhou em qualquer fase: leva junto o que o auditor anotou na aba
      if (diag && webview && !(estado.fila && estado.fila.cancelar)) {
        const linhas = await logDoAuditor(webview);
        for (const linha of linhas) diag.log.push('[auditor] ' + linha);
      }
      throw err;
    } finally {
      if (webview) abasTrabalhando.delete(webview);
      abasDaFila.delete(Number(aba));
      if (captura) captura.remover();
      // fecha a aba da conta terminada também quando ela FALHOU (login, outra conta, limite de
      // rede…): antes só a que deu certo fechava e as que falhavam ficavam abertas acumulando
      if (deveFechar && !emprestada) {
        try { await grade.fecharAba(aba); } catch (_) {}
        try { await liberarAba(aba); } catch (_) {}
      }
      if (reservou) liberarReserva(aba);
    }
  }

  /** o que contar no histórico sobre uma conta */
  function resumirConta(registro, { inicio, fim, ok, ficha, erro, diag, limiteRede }) {
    const base = {
      chave: registro.chave,
      nick: registro.nick,
      email: registro.email,
      uid: registro.uid,
      inicio,
      fim,
      ok,
      aba: (diag && diag.aba) != null ? diag.aba : null,
      fase: (diag && diag.fase) || '',
      log: (diag && diag.log) || [],
      limiteRede: Boolean(limiteRede),
    };
    if (!ok) return { ...base, erro: erro || 'não deu para auditar' };

    if (ficha && (ficha.correio || ficha.baus)) {
      const c = ficha.correio || {};
      const b = ficha.baus || {};
      const partes = [];
      if (c.cartas) partes.push(`${c.pegas || 0}/${c.cartas} carta(s)`);
      else if (c.pendentes === 0 && c.cartas) partes.push('correio já estava pego');
      if (b.abertos) partes.push(`${b.abertos} baú(s) aberto(s)`);
      if (b.restantes != null) partes.push(`restam ${b.restantes} baú(s)`);
      if (b.itens) partes.push(`${b.itens} prêmio(s)`);
      if (b.herois) partes.push(`${b.herois} herói(s) nos baús`);
      if (b.parou) partes.push('parou: ' + b.parou);
      const contagens = ficha.contagens || null;
      const supremos = contagens && contagens.supremos ? contagens.supremos.total : null;
      const fichaLida = Array.isArray(ficha.herois) && ficha.herois.length > 0;
      const resultado = (fichaLida && supremos != null ? `${supremos} supremo(s) · ` : '') + (partes.join(' · ') || 'nada a pegar');
      return {
        ...base,
        resultado,
        erro: ficha.erroColeta || undefined,
        achou: {
          supremos,
          cartas: c.cartas || 0,
          cartasPegas: c.pegas || 0,
          baus: b.abertos || 0,
          bausRestantes: b.restantes != null ? b.restantes : null,
          heroisDeBau: b.herois || 0,
          raridades: b.raridades || {},
          cupons: ficha.cupons ? Object.keys(ficha.cupons).filter((x) => ficha.cupons[x] && ficha.cupons[x].r === 'ok').length : null,
        },
      };
    }
    if (ficha && ficha.resultadoCorreioBaus) return { ...base, resultado: 'Correio e baús concluídos' };
    const contagens = ficha && ficha.contagens ? ficha.contagens : null;
    const itens = Array.isArray(ficha && ficha.itens) ? ficha.itens : [];
    const herois = Array.isArray(ficha && ficha.herois) ? ficha.herois : [];
    const cupons = ficha && ficha.cupons && typeof ficha.cupons === 'object' ? ficha.cupons : null;
    const cuponsOk = cupons ? Object.keys(cupons).filter((c) => cupons[c] && cupons[c].r === 'ok').length : null;

    let resultado;
    if (cupons && !contagens) {
      resultado = `cupons: ${cuponsOk} resgatado(s)` +
        (ficha.cuponsFechados ? ` · ${ficha.cuponsFechados} de ${Object.keys(cupons).length} já resolvido(s) nesta conta` : '') +
        (ficha.cuponsNovos ? ` (${ficha.cuponsNovos} novo(s) agora)` : '');
    } else {
      const supremos = contagens && contagens.supremos ? contagens.supremos.total : null;
      resultado =
        (ficha && ficha.status ? ficha.status : 'lida') +
        (supremos != null ? ` · ${supremos} supremo(s)` : '') +
        (contagens && contagens.miticos && contagens.miticos.total != null ? ` · ${contagens.miticos.total} mítico(s)` : '') +
        ` · ${itens.length} item(ns) · ${herois.length} herói(s) na ficha`;
    }
    // a auditoria leu a conta, mas o correio/baús falhou: o motivo tem de aparecer na linha
    // (antes ele morria aqui e a conta ficava com cara de "tudo certo, nada a pegar")
    if (ficha && ficha.erroColeta) resultado += ` · correio/baús falhou: ${ficha.erroColeta}`;

    return {
      ...base,
      resultado,
      erroColeta: (ficha && ficha.erroColeta) || undefined,
      achou: {
        supremos: contagens && contagens.supremos ? contagens.supremos.total : null,
        miticos: contagens && contagens.miticos ? contagens.miticos.total : null,
        itens: itens.length,
        herois: herois.length,
        cupons: cuponsOk,
      },
    };
  }

  /** últimas linhas que o auditor anotou dentro da aba (ajuda a explicar a falha) */
  async function logDoAuditor(webview, quantas = 25) {
    try {
      const estadoAba = await webview.executeJavaScript(
        '(window.__viAuditor && window.__viAuditor.estado) ? window.__viAuditor.estado(' + quantas + ') : null',
        true,
      );
      if (estadoAba && Array.isArray(estadoAba.log)) return estadoAba.log;
    } catch (_) {}
    return [];
  }

  /** audita a conta (perfil + heróis + itens) e grava */
  function auditarUmaConta(registro, opcoes) {
    return comContaAberta(registro, { ...opcoes, reusarSave: true }, async (webview, _aba, uid) => {
      const ficha = await lerContaDaAba(webview, uid);
      await window.launcher.viMerge([{ ...ficha, email: registro.email || ficha.email }]);
      return ficha;
    });
  }

  /** roda só os cupons que faltam nesta conta (passa cupom novo nas contas antigas) */
  function cuponsNaConta(registro, opcoes) {
    return comContaAberta(registro, opcoes, async (webview) => {
      const lista = cuponsDaConfig();
      if (!lista.length) throw new Error('nenhum cupom na lista do launcher');
      const ficha = await webview.executeJavaScript(
        '(window.__viAuditor && window.__viAuditor.resgatarCuponsAgora) ? window.__viAuditor.resgatarCuponsAgora(' +
          JSON.stringify({ cupons: lista, jaFeitos: (registro && registro.cupons) || {}, email: (registro && registro.email) || '' }) +
          ') : null',
        true,
      );
      if (!ficha) throw new Error('a aba não tem o auditor (página fora do Valor Idle?)');
      if (ficha.erro) throw new Error(ficha.erro);
      await window.launcher.viMerge([ficha]);
      return ficha;
    });
  }

  /**
   * Pega o Correio e abre os baús desta conta. Quem faz isso é o auditor, dentro da
   * aba da conta: a identidade é conferida em comContaAberta (o save da aba tem de ser
   * o mesmo uid do registro — por isso exigirUid). opcoes.cupons = true resgata também
   * os cupons que faltam, no mesmo passe pelo Correio.
   */
  function correioEBausNaConta(registro, opcoes) {
    return comContaAberta(registro, { ...opcoes, exigirUid: true }, async (webview) => {
      const lista = opcoes && opcoes.comCupons ? cuponsDaConfig() : [];
      fase(opcoes && opcoes.diag, 'correio e baús');
      const coleta = await webview.executeJavaScript(
        '(window.__viAuditor && window.__viAuditor.cuidarDaConta) ? window.__viAuditor.cuidarDaConta(' +
          JSON.stringify({ cupons: lista, jaFeitos: (registro && registro.cupons) || {} }) +
          ') : null',
        true,
      );
      if (!coleta) throw new Error('a aba não tem o auditor (página fora do Valor Idle?)');
      await esperarPilotoTerminar(webview, opcoes && opcoes.diag);
      return gravarColeta(registro, coleta);
    });
  }

  /** grava no registro o que a coleta de correio/baús rendeu (e os cupons, se houve) */
  async function gravarColeta(registro, coleta) {
    if (coleta && coleta.erro) throw new Error(coleta.erro);
    const carne = {
      uid: registro.uid,
      email: registro.email,
      nick: registro.nick,
      correio: (coleta && coleta.correio) || null,
      baus: (coleta && coleta.baus) || null,
      correioBausEm: Date.now(),
      atualizadoEm: Date.now(),
    };
    if (coleta && coleta.cupons) {
      carne.cupons = coleta.cupons;
      carne.cuponsEm = coleta.cuponsEm || Date.now();
    }
    await window.launcher.viMerge([carne]);
    return coleta;
  }

  /**
   * O piloto (VI auto) roda na mesma aba e também resgata cupons, pega cartas e abre baús.
   * Antes de ler a conta pela última vez e fechar a aba, espera ele terminar: no mínimo
   * MIN_MS, e ele tem de ficar parado em 3 checagens seguidas. Teto de MAX_MS.
   */
  const ESPERA_PILOTO = { MIN_MS: 15000, MAX_MS: 180000, PASSO_MS: 2000, QUIETAS: 3 };
  async function esperarPilotoTerminar(webview, diag) {
    fase(diag, 'esperando o piloto terminar (cupons, cartas e baús)');
    const inicio = Date.now();
    let quietas = 0;
    while (Date.now() - inicio < ESPERA_PILOTO.MAX_MS) {
      if (estado.fila && estado.fila.cancelar) return;
      let ocupado = false;
      try {
        ocupado = await webview.executeJavaScript(
          '(typeof window.__viAutoOcupado === "function") ? window.__viAutoOcupado() : null', true);
      } catch (_) { return; } // aba fechou/navegou: não há o que esperar
      if (ocupado === null || ocupado === undefined) return; // piloto desligado/ausente nesta aba
      quietas = ocupado ? 0 : quietas + 1;
      if (quietas >= ESPERA_PILOTO.QUIETAS && Date.now() - inicio >= ESPERA_PILOTO.MIN_MS) return;
      await espera(ESPERA_PILOTO.PASSO_MS);
    }
    if (diag && diag.log) diag.log.push('piloto ainda ocupado depois de ' + ESPERA_PILOTO.MAX_MS / 1000 + 's: lendo assim mesmo');
  }

  /** audita a conta e, na mesma aba, já pega o correio e abre os baús */
  function auditarECuidarNaConta(registro, opcoes) {
    return comContaAberta(registro, opcoes, async (webview, _aba, uid) => {
      let ficha = await lerContaDaAba(webview, uid);
      await window.launcher.viMerge([ficha]);
      fase(opcoes && opcoes.diag, 'correio e baús');
      let coleta = null;
      let erroColeta = '';
      try {
        coleta = await webview.executeJavaScript(
          '(window.__viAuditor && window.__viAuditor.cuidarDaConta) ? window.__viAuditor.cuidarDaConta(' +
            JSON.stringify({ cupons: cuponsDaConfig(), jaFeitos: (registro && registro.cupons) || {} }) +
            ') : null',
          true,
        );
        if (!coleta) throw new Error('a aba não tem o auditor (página fora do Valor Idle?)');
        await gravarColeta(registro, coleta);
      } catch (err) {
        // a auditoria já está gravada; a coleta é um extra — segue e conta o motivo
        erroColeta = String((err && err.message) || err);
      }
      // o que saiu dos baús e do correio entrou na conta: espera o piloto acabar e lê de novo
      // para o painel ficar com o estado final (antes a aba fechava no meio da coleta)
      await esperarPilotoTerminar(webview, opcoes && opcoes.diag);
      {
        fase(opcoes && opcoes.diag, 'lendo de novo');
        try {
          ficha = await lerContaDaAba(webview, uid);
          await window.launcher.viMerge([ficha]);
        } catch (err) {
          erroColeta = erroColeta || 'releitura depois da coleta: ' + String((err && err.message) || err);
        }
      }
      return {
        ...ficha,
        correio: coleta && coleta.correio,
        baus: coleta && coleta.baus,
        cupons: (coleta && coleta.cupons) || ficha.cupons,
        cuponsNovos: coleta && coleta.cuponsNovos,
        erroColeta,
      };
    });
  }

  async function rodarFila(acao) {
    if (estado.fila) return toast('Já existe uma fila rodando', 'erro');
    const chaves = [...estado.selecionados];
    if (!chaves.length) return toast('Selecione as contas primeiro (ou use “selecionar todas”)', 'erro');
    const comCupons = acao === 'cupons';
    const comCorreioBaus = acao === 'correio_baus';
    // na auditoria o usuário escolhe se, junto com a leitura, já pega o Correio e abre os baús
    const querColeta = comCorreioBaus || (acao === 'auditar' && (!el.comCorreio || el.comCorreio.checked));
    const trabalhar = comCorreioBaus
      ? (registro, opcoes) => correioEBausNaConta(registro, { ...opcoes, comCupons: true })
      : querColeta ? auditarECuidarNaConta
      : comCupons ? cuponsNaConta
      : auditarUmaConta;

    const fecharAbas = !el.fecharAbas || el.fecharAbas.checked;
    const porChave = new Map(normalizados().map((registro) => [registro.chave, registro]));
    const alvos = chaves.map((chave) => porChave.get(chave)).filter(Boolean);
    if (!alvos.length) return toast('As contas selecionadas não estão mais na lista', 'erro');

    const pedidas = Math.max(1, Math.floor(Number(el.paralelas?.value) || 1));
    const paralelas = Math.min(pedidas, alvos.length);
    if (pedidas > 12) {
      toast(`${pedidas} abas ao mesmo tempo: cada aba é um navegador inteiro, o computador vai sentir`, 'erro');
    }

    const pendentes = [...alvos];
    estado.fila = {
      total: alvos.length,
      passo: 0,
      feitas: 0,
      falhas: 0,
      ativas: 0,
      atual: new Set(),
      paralelas,
      acao: comCorreioBaus ? 'correio_baus' : comCupons ? 'cupons' : 'auditar',
      cancelar: false,
      abortar: null,
      soltar: null,
    };
    estado.fila.abortar = new Promise((resolve) => { estado.fila.soltar = resolve; });
    estado.filaResumo = '';
    estado.falhas = [];
    render();

    // histórico: a rodada é aberta já gravada, para sobreviver a uma queda no meio
    const contasDaCorrida = [];
    let corrida = null;
    try {
      corrida = await window.launcher.histIniciar({
        tipo: comCorreioBaus ? 'correio_baus' : comCupons ? 'cupons' : 'auditar',
        oQue: comCorreioBaus ? 'Coleta de correio e abertura de baús' : comCupons ? 'Resgate de cupons' : 'Auditoria',
        total: alvos.length,
        paralelas,
        inicio: Date.now(),
      });
    } catch (err) {
      console.warn('[auditoria] histórico não abriu:', err && err.message);
    }
    const salvarCorrida = async (extra = {}) => {
      if (!corrida) return;
      try {
        await window.launcher.histAtualizar(corrida.id, { contas: contasDaCorrida.slice(), ...extra });
      } catch (err) {
        console.warn('[auditoria] histórico não gravou:', err && err.message);
      }
    };

    let auditadas = 0;
    let falhas = 0;
    let limitesRede = 0;

    const trabalhador = async () => {
      while (pendentes.length && !estado.fila.cancelar) {
        const registro = pendentes.shift();
        const rotulo = registro.nick || registro.email;
        estado.fila.passo += 1;
        estado.fila.ativas += 1;
        estado.fila.atual.add(rotulo);
        atualizarSelecao();

        const inicioConta = Date.now();
        const diag = { fase: 'preparando', aba: null, log: [] };
        estado.diagAtual = diag;

        try {
          const ficha = await trabalhar(registro, {
            fecharAba: fecharAbas,
            avisar: (texto) => toast(texto, 'erro'),
            diag,
          });
          auditadas += 1;
          estado.selecionados.delete(registro.chave);
          contasDaCorrida.push(resumirConta(registro, { inicio: inicioConta, fim: Date.now(), ok: true, ficha, diag }));
        } catch (err) {
          const erro = String((err && err.message) || err);
          if (estado.fila.cancelar && erro === MSG_PARADA) {
            // parada pelo painel: não é falha da conta, só some da fila
            estado.fila.ativas -= 1;
            estado.fila.atual.delete(rotulo);
            atualizarSelecao();
            break;
          }
          // limite de rede não é bem "falhou": a conta não carrega nesta rede (o jogo barra a 5ª)
          const limiteRede = /limite de (rede|contas)|LIMITE DE CONTAS/i.test(erro);
          if (limiteRede) limitesRede += 1; else falhas += 1;
          estado.falhas.push({ chave: registro.chave, nick: rotulo, fase: diag.fase || '', erro, limiteRede });
          if (estado.falhas.length > 60) estado.falhas.shift();
          // o motivo fica guardado no registro: a linha mostra "Limite de rede" sem precisar da aba
          try {
            await window.launcher.viMerge([{
              uid: registro.uid,
              email: registro.email,
              nick: registro.nick,
              erro,
              limiteRede,
              erroEm: Date.now(),
              atualizadoEm: Number(registro.atualizadoEm) || Date.now(),
            }]);
          } catch (e2) {
            console.warn('[auditoria] não consegui guardar o motivo da falha:', e2 && e2.message);
          }
          contasDaCorrida.push(resumirConta(registro, { inicio: inicioConta, fim: Date.now(), ok: false, erro, diag, limiteRede }));
          console.warn('[auditoria] falha ao auditar', rotulo, erro);
        }
        await salvarCorrida({ ok: auditadas, falhas });
        // o painel mostra o que foi lido assim que cada conta termina, não só no fim da fila.
        // Só relê os dados: o carregar() também poda o mapa de abas e, com outras contas da fila
        // reservando/liberando abas ao mesmo tempo, regravaria um mapa velho.
        try {
          aplicarDados(await window.launcher.viGet());
          render();
        } catch (_) {}

        estado.fila.ativas -= 1;
        estado.fila.atual.delete(rotulo);
        estado.fila.feitas = auditadas;
        estado.fila.falhas = falhas;
        estado.fila.limites = limitesRede;
        atualizarSelecao();
        if (!estado.fila.cancelar) await espera(800);
      }
    };

    await Promise.all(Array.from({ length: paralelas }, trabalhador));

    const cancelada = !!estado.fila.cancelar;
    const parciais = contasDaCorrida.filter((c) => c.ok && c.erro).length;
    const resumo =
      `fila: ${auditadas}/${alvos.length} ${comCorreioBaus ? 'com correio e baús concluídos' : comCupons ? 'com cupons rodados' : 'auditada(s)'}` +
      `${falhas ? `, ${falhas} falha(s)` : ''}` +
      `${parciais ? `, ${parciais} com coleta incompleta` : ''}` +
      `${limitesRede ? `, ${limitesRede} com limite de rede` : ''}` +
      (paralelas > 1 ? ` · ${paralelas} abas ao mesmo tempo` : '') +
      (cancelada ? ' · cancelada' : '');
    await salvarCorrida({ fim: Date.now(), ok: auditadas, falhas, cancelada, observacoes: resumo });
    await carregarHistorico();
    estado.fila = null;
    estado.filaResumo = resumo;
    await carregar({ dasAbas: false });
    toast(resumo + (falhas ? ' — veja o console para o motivo' : ''), falhas ? 'erro' : 'ok');
  }

  function alternarSelecaoTodas(marcar) {
    const lista = chavesListadas();
    if (marcar) lista.forEach((chave) => estado.selecionados.add(chave));
    else lista.forEach((chave) => estado.selecionados.delete(chave));
    render();
  }

  function injetarLogin(pane) {
    const pendente = pane._pendingLogin;
    if (!pendente || !pane._webview || !pendente.email) return;
    const wv = pane._webview;
    let url = '';
    try { url = typeof wv.getURL === 'function' ? (wv.getURL() || '') : ''; } catch (_) {}
    if (!url) url = String(wv.src || '');
    // dom-ready de about:blank/URL vazia não é o jogo: mantém o login pendente para a página certa
    // (host exato: "valoridle.com.br.outro-site" não pode receber e-mail e senha)
    let host = '';
    try { host = new URL(url).hostname; } catch (_) {}
    if (!/(^|\.)valoridle\.com\.br$/i.test(host)) return;
    pane._pendingLogin = null;
    const restaurar = () => {
      if (!pane._pendingLogin) pane._pendingLogin = pendente;
    };
    try {
      void wv.executeJavaScript(scriptLogin(pendente.email, pendente.pw), true).catch((err) => {
        console.warn('[auditoria] login não injetado:', err && err.message);
        restaurar();
      });
    } catch (err) {
      console.warn('[auditoria] aba não aceitou o script:', err.message);
      restaurar();
    }
  }

  /** chamado pelo renderer quando uma webview termina de carregar */
  function webviewPronta(webview) {
    const pane = webview && webview.closest ? webview.closest('.pane') : null;
    if (pane && pane._pendingLogin) injetarLogin(pane);
  }

  /** login salvo (e-mail/senha) da conta que está na aba, ou null — usado pelo "Entrar em todas" */
  function loginDaAba(aba) {
    const info = contasEmUso()[String(aba)];
    if (!info || !info.uid) return null;
    const reg = normalizados().find((r) => r.uid === info.uid || r.chave === info.uid);
    if (!reg || !reg.email || !reg.pw) return null;
    return { email: reg.email, pw: reg.pw };
  }

  /**
   * Preenche o formulário de login do jogo na própria página.
   * Silencioso por padrão; loga só no console da aba para diagnóstico.
   *
   * Armadilha conhecida: o formulário `form[data-f="login"]` da landing (S1) já existe
   * no DOM enquanto o jogo ainda está em `loading` / `ACCT.mode === "local"`. Enviar
   * nesse instante não loga: o jogo cria uma conta de prévia local (uid "local") e
   * grava `valor-idle-preview-in` + `valor-idle-save-v1:local`. Por isso só enviamos
   * depois que o Firebase está pronto (`mode === "firebase"`, fora de `busy`).
   */
  function scriptLogin(email, pw) {
    return `(() => {
  const ALVO = ${JSON.stringify(String(email || ''))};
  const SENHA = ${JSON.stringify(String(pw || ''))};
  // uma injeção nova cancela a anterior (mesmo se o usuário trocou a senha ou a conta)
  window.__viLoginSeq = (window.__viLoginSeq || 0) + 1;
  const MINHA_VEZ = window.__viLoginSeq;
  const log = (...a) => console.log('[launcher:login]', ...a);
  const LIMITE_MS = 65000;
  const inicio = Date.now();
  const set = (el, valor) => {
    if (!el) return false;
    try { el.focus(); } catch (_) {}
    el.value = valor;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    return true;
  };
  const acct = () => {
    try {
      const V = window.__VI;
      const A = V && V.ACCT ? V.ACCT() : null;
      return A && typeof A === 'object' ? A : null;
    } catch (_) { return null; }
  };
  const mesmoEmail = (u) => !!u && String(u.email || '').trim().toLowerCase() === ALVO.toLowerCase();
  const formUtilizavel = (form) => {
    if (!form) return false;
    const campos = form.querySelectorAll('input');
    for (let i = 0; i < campos.length; i += 1) if (campos[i].disabled || campos[i].readOnly) return false;
    if (form.offsetParent !== null) return true;
    try { return form.getClientRects().length > 0; } catch (_) { return true; }
  };
  const acharForm = () => {
    const forms = Array.prototype.slice.call(document.querySelectorAll('form[data-f="login"]'));
    if (!forms.length) return null;
    const s1 = document.querySelector('#title .ti-cta.s1c');
    if (s1) {
      const tab = s1.querySelector('[data-s1="log"]');
      if (tab && tab.getAttribute('aria-selected') === 'false') { try { tab.click(); } catch (_) {} }
    }
    const visiveis = forms.filter(formUtilizavel);
    if (visiveis.length) return visiveis[0];
    return forms[0];
  };
  const msgDoJogo = () => {
    const m = document.querySelector('#title .ti-msg, #tiPanel .ti-msg, #title .s1c-msg');
    return m ? String(m.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120) : '';
  };
  let enviado = false;
  let ultimoDiag = 0;
  // pós-login: entrar no jogo (S1 → JOGAR) e resolver a tela "Escolha seu nick"
  let posIniciado = false, posUsaAuditor = false, posFim = false, entrarEm = 0, logouEntrada = false;
  let inicioPos = 0, nickCands = null, nickIdx = 0, nickAtual = '', nickEnvioEm = 0, ultimoErroNick = '';
  let errosS1 = 0, erroS1Pendente = false, podeEntrarEm = 0;
  const sDoJogo = () => {
    try {
      const V = window.__VI;
      return V && typeof V.S === 'function' ? V.S() : null;
    } catch (_) { return null; }
  };
  const nickDoEstado = () => {
    const s = sDoJogo();
    return (s && s.prof && String(s.prof.nick || '').trim()) || '';
  };
  const modalNickAberto = () => {
    const f = document.getElementById('nickF') ||
      document.querySelector('#modalBox.m-nick #nickF') ||
      document.querySelector('#modalBox.m-nick form');
    if (!f) return null;
    const camada = document.getElementById('modal');
    if (camada && camada.classList && camada.classList.contains('hidden')) return null;
    return f;
  };
  const jogoAberto = () => {
    const s = sDoJogo();
    return !!(s && typeof s === 'object');
  };
  const gerarCandsNick = () => {
    const lista = [];
    const add = (n) => {
      n = String(n || '').trim();
      if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) return;
      if (lista.indexOf(n) >= 0) return;
      const V = window.__VI;
      if (V && typeof V.nickNewCheck === 'function') {
        try { if (V.nickNewCheck(n)) return; } catch (_) {}
      }
      lista.push(n);
    };
    const f0 = modalNickAberto();
    const inp0 = f0 && f0.querySelector ? f0.querySelector('input[name="nick"]') : null;
    if (inp0 && inp0.value) add(inp0.value);
    const V = window.__VI;
    const u = (acct() || {}).user || {};
    if (V && typeof V.nickSuggest === 'function') {
      try { add(V.nickSuggest(u.name || u.email || ALVO)); } catch (_) {}
    }
    let base = String(u.email || u.name || ALVO || 'jogador').split('@')[0].replace(/[^A-Za-z0-9_]/g, '').slice(0, 8);
    if (base.length < 3) base = 'jogador';
    base = base.charAt(0).toUpperCase() + base.slice(1);
    for (let i = 0; i < 10 && lista.length < 5; i += 1) add(base + String(100 + Math.floor(Math.random() * 9900)));
    return lista;
  };
  const passoPosLogin = () => {
    if (posUsaAuditor || posFim) return;
    const decorridoPos = Date.now() - inicioPos;
    if (decorridoPos > 90000) {
      posFim = true;
      log('desisti: a conta ficou sem nick/entrada (' + Math.round(decorridoPos / 1000) + 's) · modalNick=' +
        !!modalNickAberto() + ' · nick=' + (nickDoEstado() || 'nenhum') + ' · msg=' + (msgDoJogo() || 'nenhuma'));
      return;
    }
    const form = modalNickAberto();
    const nick = nickDoEstado();
    if (nick && !form) { posFim = true; log('nick resolvido:', nick); return; }
    if (form) {
      if (!nickCands) { nickCands = gerarCandsNick(); nickIdx = 0; }
      if (nickEnvioEm) {
        const input0 = form.querySelector ? form.querySelector('input[name="nick"]') : null;
        const botao0 = form.querySelector ? form.querySelector('button[type="submit"], button') : null;
        const errEl = document.getElementById('nickErr');
        const errTxt = errEl ? String(errEl.textContent || '').trim() : '';
        const processando = !!(botao0 && botao0.disabled);
        if (errTxt && !processando && !(input0 && input0.disabled)) {
          ultimoErroNick = errTxt;
          log('nick ' + nickAtual + ' recusado: ' + errTxt);
          nickEnvioEm = 0; nickIdx += 1; nickAtual = '';
        } else if (Date.now() - nickEnvioEm > 9000) {
          ultimoErroNick = 'o jogo não respondeu ao nick';
          log('nick ' + nickAtual + ': tempo esgotado');
          nickEnvioEm = 0; nickIdx += 1; nickAtual = '';
        }
        return setTimeout(tentar, 300);
      }
      if (nickIdx >= nickCands.length) {
        posFim = true;
        log('desisti: o jogo recusou os nicks (' + (ultimoErroNick || 'sem detalhe') + ')');
        return;
      }
      const input = form.querySelector ? form.querySelector('input[name="nick"]') : null;
      if (!input) {
        posFim = true;
        log('desisti: formulário de nick sem campo de nick');
        return;
      }
      const cand = nickCands[nickIdx];
      set(input, cand);
      nickAtual = cand;
      const botao = form.querySelector ? form.querySelector('button[type="submit"], button') : null;
      try {
        if (botao && !botao.disabled) botao.click();
        else if (typeof form.requestSubmit === 'function') form.requestSubmit();
        else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      } catch (_) {}
      nickEnvioEm = Date.now();
      log('tentando nick', cand);
      return setTimeout(tentar, 300);
    }
    if (nickEnvioEm) {
      if (nick) { posFim = true; log('nick resolvido:', nick); return; }
      if (Date.now() - nickEnvioEm > 9000) {
        posFim = true;
        log('desisti: o modal de nick fechou sem confirmar o nick');
      }
      return setTimeout(tentar, 300);
    }
    if (!jogoAberto()) {
      const msgEl = document.querySelector('#title .s1c-msg');
      const msgTxt = msgEl ? String(msgEl.textContent || '').trim() : '';
      if (msgTxt && /n[ãa]o deu para carregar seu progresso|confira a internet/i.test(msgTxt)) {
        const btnErro = document.querySelector('#title [data-ti="enter"], #title .s1c-go, #title [data-ti="play"]');
        if (!erroS1Pendente && Date.now() >= podeEntrarEm) {
          erroS1Pendente = true;
          errosS1 += 1;
          if (errosS1 >= 3) {
            posFim = true;
            log('desisti: o jogo não entrou — ' + msgTxt.slice(0, 140));
            return;
          }
          log('S1 não carregou o progresso; tentando entrar de novo (' + errosS1 + '/2)');
          podeEntrarEm = Date.now() + 1200;
        }
        if (erroS1Pendente && btnErro && !btnErro.disabled && Date.now() >= podeEntrarEm) {
          erroS1Pendente = false;
          entrarEm = Date.now();
          podeEntrarEm = Date.now() + 1500;
          try { btnErro.click(); } catch (_) {}
          if (!logouEntrada) { logouEntrada = true; log('entrando no jogo…'); }
        }
        return setTimeout(tentar, 400);
      }
      if (Date.now() - entrarEm > 1500) {
        entrarEm = Date.now();
        const btn = document.querySelector('#title [data-ti="enter"], #title .s1c-go, #title [data-ti="play"]');
        if (btn && !btn.disabled) {
          try { btn.click(); } catch (_) {}
          if (!logouEntrada) { logouEntrada = true; log('entrando no jogo…'); }
        }
      }
    }
    return setTimeout(tentar, 400);
  };
  const tentar = () => {
    if (window.__viLoginSeq !== MINHA_VEZ) return;
    const decorrido = Date.now() - inicio;
    const A = acct();
    const u = A && A.user;
    const title = document.getElementById('title');
    const classeTitle = title ? String(title.className || '') : '';
    if (mesmoEmail(u)) {
      if (!posIniciado) {
        posIniciado = true;
        inicioPos = Date.now();
        log('logado como', ALVO);
        if (typeof window.__viGarantirNick === 'function') {
          posUsaAuditor = true;
          Promise.resolve().then(() => window.__viGarantirNick()).then((r) => {
            if (r && r.ok) log('nick resolvido:', (r && r.nick) || 'ok');
            else log('desisti: nick — ' + ((r && r.erro) || 'conta sem nick'));
          }).catch((e) => log('desisti: nick — ' + ((e && e.message) || e)));
          return;
        }
      }
      if (posUsaAuditor) return;
      return passoPosLogin();
    }
    if (decorrido > LIMITE_MS) {
      log('desisti: tempo esgotado (' + Math.round(decorrido / 1000) + 's) · modo=' + (A ? A.mode : '?') +
        ' · usuario=' + (u ? (u.email || u.uid || 'sim') : 'nenhum') +
        ' · #title=' + (classeTitle || 'ausente') +
        ' · formularios=' + document.querySelectorAll('form[data-f="login"]').length +
        ' · msg=' + (msgDoJogo() || 'nenhuma'));
      return;
    }
    if (A && A.mode === 'offline') {
      log('desisti: o jogo ficou offline sem contas (' + String(A.err || 'sem detalhe').slice(0, 120) + ')');
      return;
    }
    // Só envia quando o Firebase já está no comando e a tela saiu do "carregando/busy".
    const telaPronta = !!(title && !title.classList.contains('busy') && !title.classList.contains('out'));
    const pronto = telaPronta && (A ? A.mode === 'firebase' && A.ready !== false :
      !document.querySelector('#title .ti-cta.s1c'));
    if (enviado) {
      if (!pronto && !u && decorrido - ultimoDiag > 5000) {
        ultimoDiag = decorrido;
        log('aguardando login… modo=' + (A ? A.mode : '?') + ' · #title=' + (classeTitle || 'ausente'));
      }
      return setTimeout(tentar, 600);
    }
    const form = u ? null : acharForm();
    const emailIn = form && form.querySelector('input[name="email"]');
    const senhaIn = form && form.querySelector('input[name="pw"]');
    if (form && formUtilizavel(form)) {
      if (emailIn && emailIn.value !== ALVO) set(emailIn, ALVO);
      if (senhaIn && senhaIn.value !== SENHA) set(senhaIn, SENHA);
    }
    if (!pronto) {
      if (decorrido - ultimoDiag > 5000) {
        ultimoDiag = decorrido;
        log('aguardando o jogo ficar pronto para login… modo=' + (A ? A.mode : '?') + ' · #title=' + (classeTitle || 'ausente'));
      }
      return setTimeout(tentar, 400);
    }
    if (u) {
      // Já existe uma conta logada (outra pessoa ou prévia): sai para aparecer o formulário.
      const sair = document.querySelector('[data-ti="switch"]');
      if (sair) {
        if (decorrido - ultimoDiag > 4000) {
          ultimoDiag = decorrido;
          log('trocando de conta em', String(u.email || u.uid || 'conta atual'));
        }
        try { sair.click(); } catch (_) {}
      }
      return setTimeout(tentar, 600);
    }
    if (!emailIn || !senhaIn || !SENHA || !formUtilizavel(form)) {
      if (decorrido - ultimoDiag > 5000) {
        ultimoDiag = decorrido;
        log('aguardando o formulário de login… modo=' + (A ? A.mode : '?') + ' · #title=' + (classeTitle || 'ausente'));
      }
      return setTimeout(tentar, 500);
    }
    const botao = form.querySelector('button[type="submit"]');
    if (botao?.disabled) return setTimeout(tentar, 400);
    if (botao) { try { botao.click(); } catch (_) { return setTimeout(tentar, 400); } }
    else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    enviado = true;
    log('login enviado para', ALVO);
    setTimeout(tentar, 800);
  };
  setTimeout(tentar, 500);
})();`;
  }

  /* -------------------- entrada/saída de dados -------------------- */

  function registrosDe(payload) {
    if (Array.isArray(payload)) return payload;
    if (payload && Array.isArray(payload.registros)) return payload.registros;
    return [];
  }

  function aplicarDados(payload) {
    estado.registros = registrosDe(payload);
    estado.atualizadoEm = (payload && payload.atualizadoEm) || null;
  }

  /** esquece abas que já não existem (o usuário fechou pelo ✕ do painel do launcher) */
  function abasQueMorreram() {
    const mapa = contasEmUso();
    const abertas = new Set((window.__viGrade?.contasAbertas?.() || []).map(String));
    const mortas = Object.keys(mapa).filter((aba) => !abertas.has(aba));
    if (!mortas.length) return null;
    const proximo = { ...mapa };
    mortas.forEach((aba) => delete proximo[aba]);
    return proximo;
  }

  async function carregar({ dasAbas = true } = {}) {
    if (estado.carregando) return;
    estado.carregando = true;
    try {
      const dados = await window.launcher.viGet();
      aplicarDados(dados);
      const podado = abasQueMorreram();
      if (podado) await gravarContasEmUso(podado);
      render();
      void carregarHistorico(); // o histórico acompanha o painel
      if (dados && dados.ilegivel) toast('O arquivo da auditoria estava corrompido — recomeçando do zero', 'erro');
    } catch (err) {
      toast('Não consegui ler a auditoria: ' + err.message, 'erro');
    } finally {
      estado.carregando = false;
    }
    // ao abrir, recolhe o que as abas abertas tiverem de mais novo, sem barulho
    if (dasAbas) void puxarDasAbas({ silencioso: true });
  }

  function descreverResumo(resumoImport) {
    if (!resumoImport) return '';
    const partes = [];
    if (resumoImport.adicionados) partes.push(resumoImport.adicionados + ' nova(s)');
    if (resumoImport.atualizados) partes.push(resumoImport.atualizados + ' atualizada(s)');
    if (resumoImport.ignorados) partes.push(resumoImport.ignorados + ' ignorada(s)');
    return partes.length ? partes.join(' · ') : 'nada mudou';
  }

  /**
   * Adicionar conta na mão: o usuário digita só e-mail e senha. O resto (nick, uid,
   * heróis, itens, data de criação) vem sozinho na primeira auditoria, que lê o save
   * do jogo na aba da conta.
   */
  function abrirNovaConta() {
    el.novaContaErro.hidden = true;
    el.novaContaErro.textContent = '';
    el.novaContaEmail.value = '';
    el.novaContaSenha.value = '';
    el.novaContaAuditar.checked = true;
    el.novaContaDialog?.showModal();
    el.novaContaEmail?.focus();
  }

  el.btnNovaConta?.addEventListener('click', abrirNovaConta);

  el.novaContaForm?.addEventListener('submit', async (evento) => {
    const acao = (evento.submitter && evento.submitter.value) || 'salvar';
    if (acao !== 'salvar') return;                       // cancelar: o próprio <dialog> fecha

    const email = String(el.novaContaEmail.value || '').trim().toLowerCase();
    const pw = String(el.novaContaSenha.value || '');
    const reclamar = (texto, campo) => {
      evento.preventDefault();                           // não fecha: o usuário corrige e tenta de novo
      el.novaContaErro.textContent = texto;
      el.novaContaErro.hidden = false;
      (campo || el.novaContaSenha).focus();
    };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reclamar('Digite o e-mail que você usa como login no jogo.', el.novaContaEmail);
    if (pw.length < 4) return reclamar('A senha está curta demais — confira.', el.novaContaSenha);

    const antes = normalizados().find((registro) => registro.email && registro.email.toLowerCase() === email);
    evento.preventDefault();                             // fecha na mão, quando der certo
    try {
      const resultado = await window.launcher.viMerge([{
        email,
        pw,
        fonte: 'manual',
        criadoEm: (antes && antes.criadoEm) || Date.now(),
        atualizadoEm: Date.now(),
      }]);
      aplicarDados(resultado);
      if (el.novaContaAuditar.checked) {
        const nova = normalizados().find((registro) => registro.email && registro.email.toLowerCase() === email);
        if (nova && nova.chave) estado.selecionados.add(nova.chave);
      }
      render();
      atualizarSelecao();
      el.novaContaDialog?.close();
      const marcada = el.novaContaAuditar.checked ? ' e já deixei marcada' : '';
      toast(antes
        ? `Conta ${email} atualizada${marcada} — a auditoria completa os dados que faltam`
        : `Conta ${email} adicionada${marcada} — nick, heróis e itens vêm na primeira auditoria`);
    } catch (err) {
      reclamar('Não consegui salvar a conta: ' + ((err && err.message) || err), el.novaContaEmail);
    }
  });

  async function importarArquivo(arquivo) {
    if (!arquivo) return;
    try {
      const texto = await arquivo.text();
      const registros = registrosDe(JSON.parse(texto));
      if (!registros.length) return toast('O arquivo não tem contas reconhecíveis', 'erro');
      const resultado = await window.launcher.viMerge(registros);
      aplicarDados(resultado);
      render();
      toast('Importado: ' + registros.length + ' no arquivo · ' + descreverResumo(resultado && resultado.resumo));
    } catch (err) {
      toast('Falha ao importar: ' + err.message, 'erro');
    }
  }

  async function puxarDasAbas({ silencioso = false, soAoVivo = false } = {}) {
    const abas = [...document.querySelectorAll('#grid webview')];
    const noJogo = abas.filter((webview) => /valoridle\.com\.br/.test(urlDaAba(webview)));
    if (!noJogo.length) {
      if (!silencioso) toast('Nenhuma aba aberta no Valor Idle', 'erro');
      return;
    }

    const registros = [];
    let comDados = 0;
    let semSave = 0;
    for (const webview of noJogo) {
      // cada aba que tem o auditor responde com a ficha lida do save do jogo
      let ficha = null;
      try {
        ficha = await webview.executeJavaScript(
          '(window.__viAuditor && window.__viAuditor.auditarAgora) ? window.__viAuditor.auditarAgora(' + (soAoVivo ? '"", { aoVivo: true }' : '') + ') : null',
          true,
        );
      } catch (err) {
        console.warn('[auditoria] aba não respondeu:', err && err.message);
      }
      if (ficha && !ficha.erro && ficha.contagens && (!ficha.uid || idDeContaReal(ficha.uid))) {
        registros.push(ficha);
        comDados += 1;
        continue;
      }
      // reserva: auditoria antiga gravada no localStorage da aba (a leitura ao vivo não usa: seria dado velho)
      if (soAoVivo) continue;
      try {
        const bruto = await webview.executeJavaScript(`localStorage.getItem(${JSON.stringify(CHAVE_ABAS)}) || 'null'`, true);
        if (bruto && bruto !== 'null') {
          const lista = JSON.parse(bruto);
          if (Array.isArray(lista) && lista.length) {
            registros.push(...lista);
            comDados += 1;
            continue;
          }
        }
      } catch (_) {}
      semSave += 1;
    }

    if (!registros.length) {
      if (!silencioso && !soAoVivo) {
        toast(
          semSave
            ? 'Nenhuma aba aberta tem um save legível. Selecione a conta e use “Auditar selecionadas” para procurar o save ou fazer login.'
            : `${noJogo.length} aba(s) no jogo, nenhuma com auditoria`,
          'erro',
        );
      }
      return;
    }

    const resultado = await window.launcher.viMerge(registros);
    aplicarDados(resultado);
    render();
    if (!silencioso) toast(`Puxado de ${comDados} aba(s) · ` + descreverResumo(resultado && resultado.resumo));
  }

  // tempo real: enquanto houver aba no jogo, relê o save dela e atualiza itens/heróis/contagens
  const AO_VIVO_MS = 15000;
  let aoVivoRodando = false;
  setInterval(async () => {
    if (aoVivoRodando) return;
    aoVivoRodando = true;
    try { await puxarDasAbas({ silencioso: true, soAoVivo: true }); }
    catch (err) { console.warn('[auditoria] leitura ao vivo falhou:', err && err.message); }
    finally { aoVivoRodando = false; }
  }, AO_VIVO_MS);

  const ESCAPE_CSV = (valor) => {
    const texto = String(valor === null || valor === undefined ? '' : valor);
    return /[";\n\r]/.test(texto) ? '"' + texto.replace(/"/g, '""') + '"' : texto;
  };

  function gerarCsv() {
    const cabecalho = [
      'nick', 'email', 'status', 'veredito', 'miticos_itens', 'miticos_herois',
      'supremos_itens', 'supremos_herois', 'herois_supremos', 'herois_miticos',
      'uid', 'cupons', 'cupons_faltando', 'cartas', 'cartas_pegas', 'baus_abertos',
      'baus_restantes', 'coletado_em', 'criada_em', 'atualizada_em',
    ];
    const linhas = normalizados().map((registro) => {
      const supremos = registro.heroisLidos.filter((heroi) => Number(heroi.r) === 6).map((heroi) => heroi.nome);
      const miticos = registro.heroisLidos.filter((heroi) => Number(heroi.r) === 5).map((heroi) => heroi.nome);
      return [
        registro.nick,
        registro.email,
        registro.statusTexto || CATEGORIAS[registro.categoria],
        registro.categoria,
        registro.miticos.itens,
        registro.miticos.herois,
        registro.supremos.itens,
        registro.supremos.herois,
        supremos.join(' | '),
        miticos.join(' | '),
        registro.uid,
        registro.cuponsTotal ? registro.cuponsOk.length + '/' + registro.cuponsTotal : '',
        registro.cuponsPendentes.join(' | '),
        (registro.correio && registro.correio.cartas) || 0,
        (registro.correio && registro.correio.pegas) || 0,
        (registro.baus && registro.baus.abertos) || 0,
        registro.baus && registro.baus.restantes != null ? registro.baus.restantes : '',
        registro.correioBausEm ? new Date(registro.correioBausEm).toISOString() : '',
        registro.criadoEm ? new Date(registro.criadoEm).toISOString() : '',
        registro.atualizadoEm ? new Date(registro.atualizadoEm).toISOString() : '',
      ].map(ESCAPE_CSV).join(';');
    });
    return [cabecalho.join(';'), ...linhas].join('\r\n');
  }

  async function exportar(formato) {
    if (!estado.registros.length) return toast('Nada para exportar', 'erro');
    const hoje = new Date().toISOString().slice(0, 10);
    const conteudo =
      formato === 'csv'
        ? gerarCsv()
        : JSON.stringify({ atualizadoEm: estado.atualizadoEm || Date.now(), registros: estado.registros }, null, 2);
    const comBom = formato === 'csv' ? '\ufeff' + conteudo : conteudo;
    const nome = `auditoria-valor-idle-${hoje}.${formato}`;
    try {
      const resultado = await window.launcher.viExportFile({ nome, conteudo: comBom });
      if (resultado && resultado.salvo) toast('Salvo em ' + resultado.caminho);
    } catch (err) {
      toast('Falha ao exportar: ' + err.message, 'erro');
    }
  }

  async function removerConta(registro) {
    if (!window.confirm(`Remover ${registro.nick || registro.email} do painel?\nA conta no jogo continua existindo.`)) return;
    try {
      const resultado = await window.launcher.viRemove([registro.uid, registro.email].filter(Boolean));
      aplicarDados(resultado);
      estado.expandidos.delete(registro.chave);
      render();
      toast('Removida do painel');
    } catch (err) {
      toast('Falha ao remover: ' + err.message, 'erro');
    }
  }

  async function limparTudo() {
    if (!estado.registros.length) return toast('O painel já está vazio');
    if (!window.confirm(`Apagar as ${estado.registros.length} conta(s) do painel?\nAs contas no jogo continuam existindo. Exporte o JSON antes se quiser guardar.`)) return;
    try {
      aplicarDados(await window.launcher.viClear());
      estado.expandidos.clear();
      render();
      toast('Painel limpo');
    } catch (err) {
      toast('Falha ao limpar: ' + err.message, 'erro');
    }
  }

  /* --------------------------- boot --------------------------- */

  btnAudit.addEventListener('click', () => trocarVisao(visaoAtual() === 'audit' ? 'grid' : 'audit'));
  el.rodar?.addEventListener('click', async () => {
    if (!window.confirm('Criar e avaliar 4 contas na aba em foco?\nSe houver conta logada nela, o auditor sai dessa conta primeiro.')) return;
    const resposta = await comandarAuditor('iniciar', 4);
    if (resposta === 'iniciada') {
      toast('Maratona iniciada na aba em foco — as contas aparecem aqui sozinhas');
      trocarVisao('grid');
    }
  });
  el.parar?.addEventListener('click', async () => {
    const resposta = await comandarAuditor('parar');
    if (resposta === 'parada') toast('Maratona interrompida');
  });
  el.btnBack?.addEventListener('click', () => trocarVisao('grid'));
  el.btnImport?.addEventListener('click', () => el.file?.click());
  el.file?.addEventListener('change', (evento) => {
    const arquivo = evento.target.files && evento.target.files[0];
    evento.target.value = '';
    void importarArquivo(arquivo);
  });
  el.btnSync?.addEventListener('click', () => void puxarDasAbas());
  el.btnJson?.addEventListener('click', () => void exportar('json'));
  el.btnCsv?.addEventListener('click', () => void exportar('csv'));
  el.btnClear?.addEventListener('click', () => void limparTudo());

  el.search?.addEventListener('input', () => {
    estado.busca = el.search.value;
    render();
  });
  el.filtro?.addEventListener('change', () => {
    estado.filtro = el.filtro.value;
    render();
  });
  el.sort?.addEventListener('change', () => {
    estado.ordem = el.sort.value;
    render();
  });
  el.dados?.addEventListener('change', () => {
    estado.filtroDados = el.dados.value;
    render();
  });
  el.heroiRar?.addEventListener('change', () => {
    estado.filtroHeroiR = el.heroiRar.value;
    render();
  });
  el.heroiPot?.addEventListener('change', () => {
    estado.filtroPot = Number(el.heroiPot.value) || 0;
    render();
  });
  el.selTodas?.addEventListener('change', (evento) => alternarSelecaoTodas(evento.currentTarget.checked));
  el.btnLimparSel?.addEventListener('click', () => {
    estado.selecionados.clear();
    render();
  });
  el.btnAuditar?.addEventListener('click', () => void rodarFila('auditar'));
  el.btnCupons?.addEventListener('click', () => void rodarFila('cupons'));
  el.btnCorreioBaus?.addEventListener('click', () => void rodarFila('correio_baus'));
  el.btnCuponsEditor?.addEventListener('click', () => {
    const aberto = el.cuponsEditor.hidden;
    el.cuponsEditor.hidden = !aberto;
    if (aberto && el.cuponsTexto) el.cuponsTexto.value = cuponsDaConfig().join('\n');
  });
  el.btnCuponsFechar?.addEventListener('click', () => {
    el.cuponsEditor.hidden = true;
  });
  el.btnCuponsSalvar?.addEventListener('click', async () => {
    const lista = String(el.cuponsTexto?.value || '')
      .split(/[\s,;]+/)
      .map(normalizarCodigo)
      .filter(Boolean);
    const semDuplicar = [...new Set(lista)];
    if (!semDuplicar.length && el.cuponsTexto?.value.trim()) {
      return toast('Nenhum cupom válido na lista (4 a 24 letras/números)', 'erro');
    }
    try {
      config = await window.launcher.setConfig({ cupons: semDuplicar });
    } catch (err) {
      return toast('Não consegui salvar os cupons: ' + (err && err.message), 'erro');
    }
    if (el.cuponsQtd) el.cuponsQtd.textContent = String(semDuplicar.length);
    render();
    toast(semDuplicar.length + ' cupom(ns) na lista do launcher');
  });
  el.btnHistorico?.addEventListener('click', () => {
    const abrir = el.historicoBloco.hidden;
    el.historicoBloco.hidden = !abrir;
    el.btnHistorico.classList.toggle('is-active', abrir);
    if (abrir) void carregarHistorico();
  });
  el.btnHistFechar?.addEventListener('click', () => {
    el.historicoBloco.hidden = true;
    el.btnHistorico?.classList.remove('is-active');
  });
  el.btnHistAtualizar?.addEventListener('click', () => void carregarHistorico());
  el.btnHistLimpar?.addEventListener('click', async () => {
    try {
      await window.launcher.histLimpar();
      estado.histAbertos.clear();
      await carregarHistorico();
      toast('histórico apagado');
    } catch (err) {
      toast('não consegui limpar o histórico: ' + (err && err.message), 'erro');
    }
  });
  el.btnHistExportar?.addEventListener('click', async () => {
    const conteudo = JSON.stringify({ atualizadoEm: Date.now(), execucoes: estado.historico }, null, 2);
    const nome = `historico-auditoria-${new Date().toISOString().slice(0, 10)}.json`;
    try {
      const r = await window.launcher.histExportFile({ nome, conteudo });
      if (r && r.salvo) toast('histórico salvo em ' + r.caminho);
    } catch (err) {
      toast('não consegui salvar: ' + (err && err.message), 'erro');
    }
  });

  el.btnCancelarFila?.addEventListener('click', async () => {
    const fila = estado.fila;
    if (!fila || fila.cancelar) return;
    fila.cancelar = true;
    fila.soltar?.(); // solta na hora todo await das contas em andamento
    // pede para a conta que está na tela largar o que estiver fazendo (correio, baús, cupons)
    for (const webview of abasTrabalhando) {
      try {
        void webview.executeJavaScript('window.__viAuditor && (window.__viAuditor.pararColeta = true)').catch(() => {});
      } catch (err) {
        console.warn('[auditoria] não consegui avisar a aba para parar:', err && err.message);
      }
    }
    const grade = window.__viGrade;
    const abas = [...abasDaFila];
    toast(abas.length ? `Parando e fechando ${abas.length} aba(s)…` : 'Parando a fila…');
    atualizarSelecao();
    // fecha as janelas que a fila abriu/usava, sem esperar as contas terminarem
    for (const aba of abas) {
      try {
        await grade?.fecharAba(aba);
        await liberarAba(aba);
      } catch (err) {
        console.warn('[auditoria] não consegui fechar a aba', aba, err && err.message);
      }
    }
    atualizarSelecao();
  });

  /** espião para diagnóstico: estado da fila e últimas falhas (também usado nos testes) */
  window.__painelDebug = () => ({
    fila: estado.fila,
    falhas: estado.falhas.slice(-5),
    selecionados: estado.selecionados.size,
    diagAtual: estado.diagAtual ? { fase: estado.diagAtual.fase, aba: estado.diagAtual.aba, log: estado.diagAtual.log.slice(-6) } : null,
  });

  document.addEventListener('keydown', (evento) => {
    if (evento.key === 'Escape' && visaoAtual() === 'audit') trocarVisao('grid');
  });

  // as abas do jogo avisam quando o auditor salvou algo novo (ver guest-preload.js)
  try {
    window.launcher.onViAuditoriaAtualizada((dados) => {
      const resumo = (dados && dados.resumo) || {};
      const novas = resumo.adicionados || 0;
      if (!novas && !resumo.atualizados) return;
      if (novas) toast(`${novas} conta(s) nova(s) vindas de ${dados.origem || 'uma aba'}`, 'ok');
      if (visaoAtual() === 'audit') void carregar({ dasAbas: false });
    });
  } catch (err) {
    console.warn('[auditoria] sem canal de atualização automática:', err && err.message);
  }

  // a grade esconde-se por CSS quando o painel está aberto
  if (!document.body.dataset.view) document.body.dataset.view = 'grid';
  auditView.hidden = true;

  window.__viAudit = { webviewPronta, loginDaAba };
})();
