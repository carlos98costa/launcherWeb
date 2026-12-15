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
    selTodas: document.getElementById('auditSelTodas'),
    selInfo: document.getElementById('auditSelInfo'),
    btnAuditar: document.getElementById('btnAuditAuditar'),
    btnCupons: document.getElementById('btnAuditCupons'),
    btnCuponsEditor: document.getElementById('btnAuditCuponsEditor'),
    btnCuponsSalvar: document.getElementById('btnAuditCuponsSalvar'),
    btnCuponsFechar: document.getElementById('btnAuditCuponsFechar'),
    cuponsEditor: document.getElementById('auditCuponsEditor'),
    cuponsTexto: document.getElementById('auditCuponsTexto'),
    cuponsQtd: document.getElementById('auditCuponsQtd'),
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
    ordem: 'recentes',
    expandidos: new Set(),
    selecionados: new Set(),
    reservadas: new Set(),
    fila: null,
    filaResumo: '',
    carregando: false,
  };

  const CATEGORIAS = { boa: 'Boa', ruim: 'Ruim', parcial: 'Parcial', pendente: 'Sem veredito', falha: 'Falhou' };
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
    expirado: 'cupom expirado',
    encerrado: 'promoção encerrada',
    invalido: 'código inválido',
    'sem-login': 'precisa estar logado',
    erro: 'erro no resgate',
  };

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

    const herois = (Array.isArray(bruto.herois) ? bruto.herois : []).filter((item) => item && typeof item === 'object');
    const heroisLidos = herois.filter((item) => item.nome);
    const cupons = bruto.cupons && typeof bruto.cupons === 'object' ? bruto.cupons : {};
    const listaCupons = cuponsDaConfig();
    const cuponsOk = listaCupons.filter((codigo) => cupons[codigo] && cupons[codigo].r === 'ok');
    const cuponsPendentes = listaCupons.filter((codigo) => !(cupons[codigo] && cupons[codigo].r === 'ok'));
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
    else if (/bloquead|n[ãa]o logou|n[ãa]o confirmada|falhou|erro/i.test(erro + ' ' + statusTexto)) categoria = 'falha';

    const criadoEm = Number(bruto.criadoEm || bruto.createdAt) || 0;
    const atualizadoEm = Number(bruto.atualizadoEm || bruto.updatedAt || criadoEm) || criadoEm;

    return {
      chave: uid || email,
      uid,
      email,
      pw: String(bruto.pw || ''),
      nick: String(bruto.nick || ''),
      categoria,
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

  function filtrar() {
    const busca = estado.busca.trim().toLowerCase();
    let lista = normalizados();

    if (estado.filtro !== 'todas') lista = lista.filter((registro) => registro.categoria === estado.filtro);
    if (estado.filtroDados !== 'todos') lista = lista.filter(passaFiltroDados);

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
    const comDados = boas + ruins;

    return {
      total: lista.length,
      boas,
      ruins,
      pendentes,
      falhas,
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

  const ATRIBUTOS_6 = [
    ['atk', 'ATQ', 'Ataque'],
    ['as', 'V.ATQ', 'Vel. Ataque'],
    ['crit', 'CRIT', 'Crítico'],
    ['def', 'DEF', 'Defesa'],
    ['ms', 'MOV', 'Movimento'],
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
          h('i', { text: curto }),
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
      h('span', { class: 'audit-item-slot', text: item.slot || '' }),
      detalhe.length ? h('span', { class: 'audit-item-linhas', text: detalhe.join(' · ') }) : null,
      item.equipadoEm ? h('span', { class: 'audit-item-eq', text: 'em ' + item.equipadoEm }) : null,
      item.fonte && item.fonte !== 'tooltip do jogo' ? h('span', { class: 'audit-hero-erro', text: item.fonte }) : null,
    );
  }

  function detalheConta(registro) {
    const blocos = [];

    if (registro.heroisLidos.length) {
      const supremos = registro.heroisLidos.filter((heroi) => Number(heroi.r) === 6);
      const miticos = registro.heroisLidos.filter((heroi) => Number(heroi.r) === 5);
      const outros = registro.heroisLidos.filter((heroi) => ![5, 6].includes(Number(heroi.r)));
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
          outros.length
            ? h('div', { class: 'audit-herois-grupo' }, h('span', { class: 'audit-herois-titulo', text: `Outros lendários (${outros.length})` }), outros.map((h2) => linhaHeroi(h2, registro)))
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
            ? 'Nenhum herói lendário registrado nesta conta.'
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
              `Cupons (${registro.cuponsOk.length}/${registro.cuponsTotal} resgatados)` +
              (registro.cuponsEm ? ' · última rodada em ' + fmtData(registro.cuponsEm) : ''),
          }),
          h(
            'div',
            { class: 'audit-cupons-lista' },
            ...cuponsDaConfig().map((codigo) => {
              const dado = registro.cupons[codigo];
              const r = dado ? dado.r : 'pendente';
              const rotulo = dado ? CUPOM_ROTULO[r] || r : 'ainda não tentado nesta conta';
              return h('span', {
                class: 'audit-cupom is-' + r,
                title: rotulo + (dado && dado.msg ? ' — ' + dado.msg : '') + (dado && dado.em ? ' (' + fmtData(dado.em) + ')' : ''),
                text: (r === 'ok' ? '✓ ' : r === 'pendente' ? '· ' : '✕ ') + codigo,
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
          registro.cuponsTotal
            ? h('span', {
                class: 'audit-cupom-tag' + (registro.cuponsPendentes.length ? ' is-faltando' : ' is-completo'),
                title: registro.cuponsPendentes.length
                  ? 'Faltam: ' + registro.cuponsPendentes.join(', ')
                  : 'Todos os cupons conhecidos já foram resgatados nesta conta',
                text: '🎟 ' + registro.cuponsOk.length + '/' + registro.cuponsTotal,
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
    if (el.btnCupons) {
      el.btnCupons.disabled = estado.selecionados.size === 0 || !!estado.fila;
      const quantos = cuponsDaConfig().length;
      const escolhidas = estado.selecionados.size;
      el.btnCupons.textContent = `🎟 Resgatar cupons${escolhidas ? ' (' + escolhidas + ')' : ''} · lista com ${quantos}`;
      el.btnCupons.title = `Tenta nos selecionados só os cupons que ainda não foram resgatados (lista com ${quantos})`;
    }
    if (el.cuponsQtd) el.cuponsQtd.textContent = String(cuponsDaConfig().length);
    if (el.btnCancelarFila) el.btnCancelarFila.hidden = !estado.fila;
    if (el.filaStatus) {
      el.filaStatus.textContent = estado.fila
        ? `${estado.fila.acao === 'cupons' ? 'resgatando' : 'auditando'} ${estado.fila.passo}/${estado.fila.total}` +
          (estado.fila.paralelas > 1 ? ` (${estado.fila.ativas} em paralelo)` : '') +
          `: ${[...estado.fila.atual].join(', ')}` +
          (estado.fila.falhas ? ` · ${estado.fila.falhas} falha(s)` : '')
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

  async function gravarContasEmUso(proximo) {
    config = await window.launcher.setConfig({ contasEmUso: proximo });
    return contasEmUso();
  }

  async function marcarAba(aba, registro) {
    const mapa = {
      ...contasEmUso(),
      [String(aba)]: { uid: registro.uid || '', email: registro.email || '', nick: registro.nick || '', desde: Date.now() },
    };
    return gravarContasEmUso(mapa);
  }

  async function liberarAba(aba) {
    const mapa = { ...contasEmUso() };
    delete mapa[String(aba)];
    return gravarContasEmUso(mapa);
  }

  /** primeira aba aberta que não está rodando nenhuma conta (nem reservada por outra) */
  function abaSemConta() {
    const mapa = contasEmUso();
    const abertas = window.__viGrade?.contasAbertas?.() || [];
    const ocupadas = new Set([...Object.keys(mapa), ...estado.reservadas].map(String));
    return abertas.find((id) => !ocupadas.has(String(id))) ?? null;
  }

  /**
   * Reserva uma aba para uma conta: usa uma livre ou cria uma nova. A reserva é
   * marcada na hora (antes de qualquer await) para que duas contas em paralelo
   * não peguem a mesma aba.
   */
  async function reservarAba() {
    const grade = window.__viGrade;
    if (!grade) throw new Error('a grade do launcher não respondeu');
    const livre = abaSemConta();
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
    if (!pane) {
      liberarReserva(aba);
      return toast('Não consegui preparar a aba ' + aba, 'erro');
    }

    pane._pendingLogin = { email: registro.email, pw: registro.pw };
    if (pane._urlInput) pane._urlInput.value = URL_JOGO;
    if (pane._webview) {
      pane._webview.src = URL_JOGO;
      pane._showWebview?.();
    }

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


  /* ---------------- fila: auditar em massa o que foi selecionado ---------------- */

  const espera = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** espera a conta entrar no jogo (a aba preenche o login sozinha) */
  async function esperarLogin(webview, uidEsperado, limiteMs) {
    const inicio = Date.now();
    let ultimo = null;
    while (Date.now() - inicio < limiteMs) {
      try {
        ultimo = await webview.executeJavaScript(
          '(window.__VI && window.__VI.ACCT && window.__VI.ACCT().user && window.__VI.ACCT().user.uid) || null',
          true,
        );
      } catch (_) {
        ultimo = null;
      }
      if (ultimo) return ultimo;
      await espera(1200);
    }
    return null;
  }

  async function lerContaDaAba(webview) {
    const ficha = await webview.executeJavaScript(
      '(window.__viAuditor && window.__viAuditor.auditarAgora) ? window.__viAuditor.auditarAgora() : null',
      true,
    );
    if (!ficha) throw new Error('a aba não tem o auditor (página fora do Valor Idle?)');
    if (ficha.erro) throw new Error(ficha.erro);
    return ficha;
  }

  /**
   * Abre (ou reaproveita) a aba da conta, entra no jogo e espera o login. Depois
   * entrega a webview para o trabalho pedido (auditar, resgatar cupons…) e, se for
   * o caso, fecha a aba. A reserva é liberada mesmo quando algo falha.
   */
  async function comContaAberta(registro, { fecharAba: deveFechar, avisar }, trabalho) {
    const grade = window.__viGrade;
    if (!grade) throw new Error('a grade do launcher não respondeu');

    let aba = abaDaConta(registro);
    if (aba != null && !grade.panePorId(aba)) aba = null;
    let reservou = false;
    if (aba == null) {
      aba = await reservarAba();
      reservou = true;
    }

    try {
      const pane = grade.panePorId(aba);
      if (!pane) throw new Error('não consegui preparar a aba ' + aba);
      const webview = pane._webview;
      if (!webview) throw new Error('a aba ' + aba + ' não tem navegador');

      const precisaNavegar = !/valoridle\.com\.br/.test(urlDaAba(webview));
      pane._pendingLogin = { email: registro.email, pw: registro.pw };
      if (pane._urlInput) pane._urlInput.value = URL_JOGO;
      if (precisaNavegar) {
        webview.src = URL_JOGO;
        pane._showWebview?.();
      } else {
        injetarLogin(pane); // já está no jogo: preenche o login na hora
      }
      await marcarAba(aba, registro);

      const uid = await esperarLogin(webview, registro.uid, precisaNavegar ? 70000 : 30000);
      if (!uid) throw new Error('a conta não logou a tempo (aba ' + aba + ')');
      if (registro.uid && uid !== registro.uid) {
        avisar?.(`atenção: a aba ${aba} logou como ${String(uid).slice(0, 8)}…, não ${String(registro.uid).slice(0, 8)}…`);
      }

      const ficha = await trabalho(webview, aba, uid);

      if (deveFechar) {
        await grade.fecharAba(aba);
        await liberarAba(aba);
      }
      return ficha;
    } finally {
      if (reservou) liberarReserva(aba);
    }
  }

  /** audita a conta (perfil + heróis + itens) e grava */
  function auditarUmaConta(registro, opcoes) {
    return comContaAberta(registro, opcoes, async (webview) => {
      const ficha = await lerContaDaAba(webview);
      await window.launcher.viMerge([ficha]);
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
          JSON.stringify(lista) +
          ') : null',
        true,
      );
      if (!ficha) throw new Error('a aba não tem o auditor (página fora do Valor Idle?)');
      if (ficha.erro) throw new Error(ficha.erro);
      await window.launcher.viMerge([ficha]);
      return ficha;
    });
  }

  async function rodarFila(acao) {
    if (estado.fila) return toast('Já existe uma fila rodando', 'erro');
    const chaves = [...estado.selecionados];
    if (!chaves.length) return toast('Selecione as contas primeiro (ou use “selecionar todas”)', 'erro');
    const comCupons = acao === 'cupons';
    const trabalhar = comCupons ? cuponsNaConta : auditarUmaConta;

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
      acao: comCupons ? 'cupons' : 'auditar',
      cancelar: false,
    };
    estado.filaResumo = '';
    render();

    let auditadas = 0;
    let falhas = 0;

    const trabalhador = async () => {
      while (pendentes.length && !estado.fila.cancelar) {
        const registro = pendentes.shift();
        const rotulo = registro.nick || registro.email;
        estado.fila.passo += 1;
        estado.fila.ativas += 1;
        estado.fila.atual.add(rotulo);
        atualizarSelecao();

        try {
          await trabalhar(registro, {
            fecharAba: fecharAbas,
            avisar: (texto) => toast(texto, 'erro'),
          });
          auditadas += 1;
          estado.selecionados.delete(registro.chave);
        } catch (err) {
          falhas += 1;
          console.warn('[auditoria] falha ao auditar', rotulo, err && err.message);
        }

        estado.fila.ativas -= 1;
        estado.fila.atual.delete(rotulo);
        estado.fila.feitas = auditadas;
        estado.fila.falhas = falhas;
        atualizarSelecao();
        await espera(800);
      }
    };

    await Promise.all(Array.from({ length: paralelas }, trabalhador));

    const resumo =
      `fila: ${auditadas}/${alvos.length} ${comCupons ? 'com cupons rodados' : 'auditada(s)'}` +
      `${falhas ? `, ${falhas} falha(s)` : ''}` +
      (paralelas > 1 ? ` · ${paralelas} abas ao mesmo tempo` : '');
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
    pane._pendingLogin = null;
    if (!pendente || !pane._webview || !pendente.email) return;
    try {
      void pane._webview.executeJavaScript(scriptLogin(pendente.email, pendente.pw), true).catch((err) => {
        console.warn('[auditoria] login não injetado:', err && err.message);
      });
    } catch (err) {
      console.warn('[auditoria] aba não aceitou o script:', err.message);
    }
  }

  /** chamado pelo renderer quando uma webview termina de carregar */
  function webviewPronta(webview) {
    const pane = webview && webview.closest ? webview.closest('.pane') : null;
    if (pane && pane._pendingLogin) injetarLogin(pane);
  }

  /**
   * Preenche o formulário de login do jogo na própria página.
   * Silencioso por padrão; loga só no console da aba para diagnóstico.
   */
  function scriptLogin(email, pw) {
    return `(() => {
  const ALVO = ${JSON.stringify(String(email || ''))};
  const SENHA = ${JSON.stringify(String(pw || ''))};
  const log = (...a) => console.log('[launcher:login]', ...a);
  const set = (el, valor) => {
    if (!el) return false;
    el.focus();
    el.value = valor;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    return true;
  };
  const inicio = Date.now();
  let enviado = false;
  const tentar = () => {
    if (Date.now() - inicio > 30000) { log('desisti: o formulário de login não apareceu'); return; }
    const V = window.__VI;
    const atual = V && V.ACCT && V.ACCT().user;
    const mesmoEmail = atual && String(atual.email || '').toLowerCase() === ALVO.toLowerCase();
    if (enviado) {
      if (mesmoEmail) return log('logado como', ALVO);
      return setTimeout(tentar, 600);
    }
    if (mesmoEmail) return log('já estava logado como', ALVO);
    const form = document.querySelector('form[data-f="login"]');
    if (!form) {
      if (atual) {
        const sair = document.querySelector('[data-ti="switch"]');
        if (sair) sair.click();
      }
      return setTimeout(tentar, 600);
    }
    set(form.querySelector('input[name="email"]'), ALVO);
    set(form.querySelector('input[name="pw"]'), SENHA);
    const botao = form.querySelector('button[type="submit"]');
    if (botao) botao.click();
    else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    enviado = true;
    log('login enviado para', ALVO);
    setTimeout(tentar, 800);
  };
  setTimeout(tentar, 700);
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

  async function puxarDasAbas({ silencioso = false } = {}) {
    const abas = [...document.querySelectorAll('#grid webview')];
    const noJogo = abas.filter((webview) => /valoridle\.com\.br/.test(urlDaAba(webview)));
    if (!noJogo.length) {
      if (!silencioso) toast('Nenhuma aba aberta no Valor Idle', 'erro');
      return;
    }

    const registros = [];
    let comDados = 0;
    for (const webview of noJogo) {
      try {
        const bruto = await webview.executeJavaScript(`localStorage.getItem(${JSON.stringify(CHAVE_ABAS)}) || 'null'`, true);
        if (!bruto || bruto === 'null') continue;
        const lista = JSON.parse(bruto);
        if (Array.isArray(lista) && lista.length) {
          registros.push(...lista);
          comDados += 1;
        }
      } catch (err) {
        console.warn('[auditoria] aba não respondeu:', err && err.message);
      }
    }

    if (!registros.length) {
      if (!silencioso) toast(`${noJogo.length} aba(s) no jogo, nenhuma com auditoria salva`, 'erro');
      return;
    }

    const resultado = await window.launcher.viMerge(registros);
    aplicarDados(resultado);
    render();
    if (!silencioso) toast(`Puxado de ${comDados} aba(s) · ` + descreverResumo(resultado && resultado.resumo));
  }

  const ESCAPE_CSV = (valor) => {
    const texto = String(valor === null || valor === undefined ? '' : valor);
    return /[";\n\r]/.test(texto) ? '"' + texto.replace(/"/g, '""') + '"' : texto;
  };

  function gerarCsv() {
    const cabecalho = [
      'nick', 'email', 'status', 'veredito', 'miticos_itens', 'miticos_herois',
      'supremos_itens', 'supremos_herois', 'herois_supremos', 'herois_miticos',
      'uid', 'cupons', 'cupons_faltando', 'criada_em', 'atualizada_em',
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
  el.selTodas?.addEventListener('change', (evento) => alternarSelecaoTodas(evento.currentTarget.checked));
  el.btnLimparSel?.addEventListener('click', () => {
    estado.selecionados.clear();
    render();
  });
  el.btnAuditar?.addEventListener('click', () => void rodarFila('auditar'));
  el.btnCupons?.addEventListener('click', () => void rodarFila('cupons'));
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
    if (!semDuplicar.length) return toast('Nenhum cupom válido na lista (4 a 24 letras/números)', 'erro');
    try {
      config = await window.launcher.setConfig({ cupons: semDuplicar });
    } catch (err) {
      return toast('Não consegui salvar os cupons: ' + (err && err.message), 'erro');
    }
    if (el.cuponsQtd) el.cuponsQtd.textContent = String(semDuplicar.length);
    render();
    toast(semDuplicar.length + ' cupom(ns) na lista do launcher');
  });
  el.btnCancelarFila?.addEventListener('click', () => {
    if (!estado.fila) return;
    estado.fila.cancelar = true;
    toast('A fila para depois desta conta');
    atualizarSelecao();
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

  window.__viAudit = { webviewPronta };
})();
