/* Página "Buscar heróis" (Supremo & Mítico) do Valor Idle.
 *
 * Coloca num só lugar todos os heróis míticos/supremos que a auditoria já leu
 * nas contas, com busca, filtros (raridade, atributo principal, potencial,
 * itens equipados), favoritos no navegador e export CSV do resultado filtrado.
 *
 * Os heróis vêm do mesmo `valor-auditoria.json` do painel Auditoria (IPC vi:get)
 * — auditar a conta é o que alimenta esta página, e ela atualiza sozinha quando
 * uma aba grava algo novo (vi:auditoria-atualizada).
 */
(() => {
  'use strict';

  const view = document.getElementById('heroisView');
  const btnHerois = document.getElementById('btnHerois');
  if (!view || !btnHerois) return;

  const el = {
    subtitle: document.getElementById('hrSubtitle'),
    search: document.getElementById('hrSearch'),
    rara: document.getElementById('hrFiltRara'),
    atrib: document.getElementById('hrFiltAtrib'),
    pot: document.getElementById('hrFiltPot'),
    eq: document.getElementById('hrFiltEq'),
    nRes: document.getElementById('hrNRes'),
    nTot: document.getElementById('hrNtot'),
    nFav: document.getElementById('hrNfFav'),
    btnFav: document.getElementById('hrBtnFav'),
    btnLimpar: document.getElementById('hrBtnLimpar'),
    ordem: document.getElementById('hrOrdem'),
    tb: document.getElementById('hrTb'),
    btnCsv: document.getElementById('btnHeroisCsv'),
    btnBack: document.getElementById('btnHeroisBack'),
  };

  /* os 6 atributos que o jogo mostra no detalhe do herói (mesmas chaves/curtos do painel) */
  const ATTR = {
    atk: { c: 'ATQ', n: 'Ataque' },
    def: { c: 'DEF', n: 'Defesa' },
    as: { c: 'VAT', n: 'Vel. Ataque' },
    ms: { c: 'VMO', n: 'Movimento' },
    crit: { c: 'CRT', n: 'Crítico' },
    sup: { c: 'SUP', n: 'Suporte' },
  };
  const ATTR_ORDEM = ['atk', 'def', 'as', 'ms', 'crit', 'sup'];

  const FAV_STORAGE = 'valor_idle_favoritos_herois_v1';

  let favs = {};
  try { favs = JSON.parse(localStorage.getItem(FAV_STORAGE) || '{}') || {}; } catch (e) { favs = {}; }

  const estado = {
    registros: [],
    herois: [],
    atualizadoEm: null,
    carregado: false,
    q: '',
    rara: '',
    atrib: '',
    potMin: 0,
    eq: false,
    fav: false,
    ordem: 'rele',
  };

  function salvarFavs() { try { localStorage.setItem(FAV_STORAGE, JSON.stringify(favs)); } catch (e) {} }
  function totalFavs() { let n = 0; for (const k in favs) if (favs[k]) n += 1; return n; }
  function favKey(d) { return [d.conta, d.nome].join('|'); }

  let timerToast = 0;
  function toast(mensagem, tipo = 'ok') {
    let caixa = document.getElementById('hrToast');
    if (!caixa) {
      caixa = document.createElement('div');
      caixa.id = 'hrToast';
      caixa.className = 'audit-toast';
      caixa.setAttribute('role', 'status');
      document.body.appendChild(caixa);
    }
    caixa.textContent = String(mensagem);
    caixa.dataset.tipo = tipo;
    caixa.classList.add('show');
    clearTimeout(timerToast);
    timerToast = setTimeout(() => caixa.classList.remove('show'), 2600);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  }

  function fmtNum(n) {
    return Number(n || 0).toLocaleString('pt-BR');
  }

  /* ------------------------------ dados ------------------------------ */

  /** atributo principal do herói: a chave marcada como principal nos 6 atributos */
  function atributoPrincipal(heroi) {
    const a = heroi && heroi.atributos;
    if (!a || typeof a !== 'object') return null;
    for (const chave of ATTR_ORDEM) {
      if (a[chave] && a[chave].principal) return { chave, c: a[chave].curto || ATTR[chave].c };
    }
    return null;
  }

  /** itens míticos/supremos equipados em cada herói (mesma regra do painel:
   *  o "equipadoEm" do item começa com o nome do herói, antes do " · slot") */
  function itensPorHeroi(reg) {
    const mapa = new Map();
    const itens = Array.isArray(reg.itens) ? reg.itens : [];
    for (const item of itens) {
      if (!item || typeof item !== 'object') continue;
      if ((Number(item.r) || 0) < 5) continue;
      const alvo = String(item.equipadoEm || '').split('·')[0].trim();
      if (!alvo) continue;
      if (!mapa.has(alvo)) mapa.set(alvo, []);
      const nome = item.nome
        + (item.refino && !new RegExp('\\+' + item.refino + '\\s*$').test(item.nome || '') ? ' +' + item.refino : '');
      mapa.get(alvo).push(nome);
    }
    return mapa;
  }

  /**
   * Achata os registros da auditoria numa lista de heróis (só míticos 5 e supremos 6):
   * conta/nick/nome/raridade/poder/potencial/atributos/itensEq.
   */
  function montarHerois(registros) {
    const lista = [];
    for (const reg of registros) {
      if (!reg || typeof reg !== 'object') continue;
      const conta = reg.email || '';
      const nick = reg.nick || '';
      const equip = itensPorHeroi(reg);
      const herois = Array.isArray(reg.herois) ? reg.herois : [];
      for (const heroi of herois) {
        if (!heroi || typeof heroi !== 'object' || !heroi.nome) continue;
        const r = Number(heroi.r) || 0;
        if (r < 5) continue;
        const principal = atributoPrincipal(heroi);
        lista.push({
          conta,
          nick,
          nome: String(heroi.nome),
          raridade: heroi.raridade || (r === 6 ? 'Supremo' : 'Mítico'),
          r,
          poder: heroi.poder || (heroi.poderNumero != null ? fmtNum(heroi.poderNumero) : ''),
          poderAprox: !!heroi.poderAproximado,
          poderNum: Number(heroi.poderNumero) || 0,
          potencial: heroi.potencial == null ? null : Number(heroi.potencial),
          potencialFaixa: heroi.potencialFaixa || '',
          atributos: heroi.atributos && typeof heroi.atributos === 'object' ? heroi.atributos : {},
          principalChave: principal ? principal.chave : '',
          principalCurto: principal ? principal.c : '',
          itensEq: equip.get(String(heroi.nome)) || [],
        });
      }
    }
    return lista;
  }

  function aplicar({ registros, atualizadoEm }) {
    estado.registros = registros;
    estado.atualizadoEm = atualizadoEm;
    estado.herois = montarHerois(registros);
    montarFiltros(); // metadados dos filtros (atributos/potenciais) vêm dos dados
    estado.carregado = true;
    atualizarTitulo();
    render();
  }

  async function carregar() {
    try {
      const dados = await window.launcher.viGet();
      aplicar({ registros: dados && Array.isArray(dados.registros) ? dados.registros : [], atualizadoEm: dados && dados.atualizadoEm });
    } catch (err) {
      console.warn('[herois] falha ao carregar a auditoria:', err && err.message);
      if (el.subtitle) el.subtitle.textContent = 'Falha ao carregar a auditoria salva';
    }
  }

  function atualizarTitulo() {
    if (!el.subtitle) return;
    const n = estado.herois.length;
    const contas = new Set(estado.herois.map((d) => d.conta)).size;
    const nSup = estado.herois.filter((d) => d.r === 6).length;
    if (!n) {
      el.subtitle.textContent = estado.registros.length
        ? `Nenhum herói Supremo/Mítico lido ainda em ${estado.registros.length} conta(s) auditada(s)`
        : 'Nenhum dado carregado';
      return;
    }
    el.subtitle.textContent = `${n} herói(s) lido(s) em ${contas} conta(s) · ${nSup} supremo(s) · ${n - nSup} mítico(s)`;
  }

  /* ------------------------------ filtros ------------------------------ */

  function chipFil(container, opcoes, chave) {
    if (!container) return;
    container.innerHTML = '';
    for (const op of opcoes) {
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'hr-chip' + (op.cls ? ' ' + op.cls : '');
      c.textContent = op.label + (op.count !== undefined ? ' (' + op.count + ')' : '');
      c.dataset.v = op.valor;
      if (op.titulo) c.title = op.titulo;
      c.setAttribute('aria-pressed', op.valor !== '' && op.valor === estado[chave] ? 'true' : 'false');
      c.addEventListener('click', () => {
        const ligado = op.valor === estado[chave];
        for (const outro of container.querySelectorAll('.hr-chip')) {
          outro.classList.remove('on');
          outro.setAttribute('aria-pressed', 'false');
        }
        estado[chave] = ligado ? '' : op.valor;
        if (!ligado) {
          c.classList.add('on');
          c.setAttribute('aria-pressed', 'true');
        }
        render();
      });
      container.appendChild(c);
    }
  }

  function montarFiltros() {
    const nSup = estado.herois.filter((d) => d.r === 6).length;
    chipFil(el.rara, [
      { label: 'Todas', valor: '' },
      { label: 'Supremo', valor: 'Supremo', cls: 'c-sup', count: nSup },
      { label: 'Mítico', valor: 'Mítico', cls: 'c-mit', count: estado.herois.length - nSup },
    ], 'rara');

    const porAtrib = {};
    for (const d of estado.herois) if (d.principalChave) porAtrib[d.principalChave] = (porAtrib[d.principalChave] || 0) + 1;
    const opAtrib = [{ label: 'Todos', valor: '' }];
    ATTR_ORDEM.forEach((chave) => {
      if (porAtrib[chave]) opAtrib.push({ label: ATTR[chave].c, valor: chave, count: porAtrib[chave], titulo: ATTR[chave].n });
    });
    chipFil(el.atrib, opAtrib, 'atrib');

    if (el.pot) {
      const pots = [...new Set(estado.herois.filter((d) => d.potencial != null).map((d) => d.potencial))].sort((a, b) => a - b);
      const anterior = el.pot.value;
      el.pot.innerHTML = '<option value="">Qualquer</option>';
      for (const p of pots) {
        const o = document.createElement('option');
        o.value = String(p);
        o.textContent = '≥ ' + p;
        el.pot.appendChild(o);
      }
      if (pots.map(String).includes(anterior)) el.pot.value = anterior;
      else { el.pot.value = ''; estado.potMin = 0; }
    }
  }

  function filtro(d) {
    if (estado.q) {
      const alvo = (d.nome + ' ' + d.nick + ' ' + d.conta + ' ' + d.principalCurto).toLowerCase();
      if (!alvo.includes(estado.q)) return false;
    }
    if (estado.rara && d.raridade !== estado.rara) return false;
    if (estado.atrib && d.principalChave !== estado.atrib) return false;
    if (estado.potMin && (d.potencial == null || d.potencial < estado.potMin)) return false;
    if (estado.eq && !d.itensEq.length) return false;
    if (estado.fav && !favs[favKey(d)]) return false;
    return true;
  }

  function ordenar(lista) {
    const pot = (d) => (d.potencial == null ? -1 : d.potencial);
    const contaNome = (d) => (d.nick || d.conta || '').toLowerCase();
    switch (estado.ordem) {
      case 'nome':
        lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
        break;
      case 'potencial':
        lista.sort((a, b) => pot(b) - pot(a) || b.poderNum - a.poderNum || a.nome.localeCompare(b.nome, 'pt-BR'));
        break;
      case 'poder':
        lista.sort((a, b) => b.poderNum - a.poderNum || pot(b) - pot(a) || a.nome.localeCompare(b.nome, 'pt-BR'));
        break;
      case 'conta':
        lista.sort((a, b) => contaNome(a).localeCompare(contaNome(b), 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR'));
        break;
      default: // 'rele'
        lista.sort((a, b) => b.r - a.r || pot(b) - pot(a) || b.poderNum - a.poderNum || a.nome.localeCompare(b.nome, 'pt-BR'));
    }
    return lista;
  }

  function sincronizarChips(container, valor) {
    if (!container) return;
    for (const c of container.querySelectorAll('.hr-chip')) {
      const on = valor !== '' && c.dataset.v === valor;
      c.classList.toggle('on', on);
      c.setAttribute('aria-pressed', String(on));
    }
  }

  function marcarFiltrosNaTela() {
    sincronizarChips(el.rara, estado.rara);
    sincronizarChips(el.atrib, estado.atrib);
    if (el.search) el.search.value = estado.q;
    if (el.pot) el.pot.value = estado.potMin ? String(estado.potMin) : '';
    if (el.eq) el.eq.checked = estado.eq;
    if (el.ordem) el.ordem.value = estado.ordem;
    if (el.btnFav) el.btnFav.classList.toggle('on', estado.fav);
  }

  /* ------------------------------ render ------------------------------ */

  function chipsAtributos(atributos) {
    const pecas = [];
    for (const chave of ATTR_ORDEM) {
      const dado = atributos[chave];
      if (!dado) continue;
      const titulo = ATTR[chave].n
        + (dado.principal ? ' · atributo principal da função' : '')
        + (dado.itens ? ' · itens: +' + fmtNum(dado.itens) : '');
      pecas.push(
        '<span class="hr-atributo' + (dado.principal ? ' is-principal' : '') + '" title="' + esc(titulo) + '">'
        + '<i>' + esc(dado.curto || ATTR[chave].c) + '</i>'
        + '<b>' + (dado.valor == null ? '—' : fmtNum(dado.valor)) + '</b>'
        + (dado.itens ? '<small>+' + fmtNum(dado.itens) + '</small>' : '')
        + '</span>',
      );
    }
    return pecas.length ? '<span class="hr-atributos">' + pecas.join('') + '</span>' : '<span class="hr-muted">—</span>';
  }

  function render() {
    const lista = ordenar(estado.herois.filter(filtro));
    if (el.nTot) el.nTot.textContent = String(estado.herois.length);
    if (el.nRes) el.nRes.textContent = String(lista.length);
    if (el.nFav) el.nFav.textContent = String(totalFavs());
    if (!el.tb) return;

    if (!estado.herois.length) {
      if (!estado.registros.length) {
        // nenhuma conta auditada ainda: vazio com caminho de saída
        el.tb.innerHTML = '<tr><td colspan="8"><div class="hr-vazio-bloco">'
          + '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>'
          + '<b>Nenhum herói Supremo/Mítico ainda</b>'
          + '<span>Audite as contas no painel Auditoria — os heróis lidos aparecem aqui sozinhos, com atualização automática.</span>'
          + '<button type="button" class="btn-mini hr-vazio-acao">Abrir Auditoria</button>'
          + '</div></td></tr>';
        const acao = el.tb.querySelector('.hr-vazio-acao');
        if (acao) acao.addEventListener('click', () => trocar('audit'));
        return;
      }
      el.tb.innerHTML = '<tr><td colspan="8" class="hr-vazio">Nenhum herói Supremo/Mítico lido nestas contas ainda</td></tr>';
      return;
    }

    if (!lista.length) {
      el.tb.innerHTML = '<tr><td colspan="8" class="hr-vazio">'
        + esc(estado.fav ? 'Nenhum herói favoritado corresponde aos filtros.' : 'Nenhum herói corresponde aos filtros.')
        + '</td></tr>';
      return;
    }

    const linhas = lista.map((d) => {
      const fav = !!favs[favKey(d)];
      return '<tr>'
        + '<td><button type="button" class="hr-star' + (fav ? ' on' : '') + '" data-k="' + esc(favKey(d)) + '" aria-pressed="' + (fav ? 'true' : 'false') + '" title="' + (fav ? 'Remover dos favoritos' : 'Favoritar') + '">' + (fav ? '★' : '☆') + '</button></td>'
        + '<td><span class="hr-rara ' + (d.r === 6 ? 'hr-rara-sup' : 'hr-rara-mit') + '">' + esc(d.raridade) + '</span></td>'
        + '<td class="hr-nome">' + esc(d.nome) + '</td>'
        + '<td class="hr-poder">' + (d.poderAprox ? '~' : '') + esc(d.poder || '—') + '</td>'
        + '<td class="hr-pot">' + (d.potencial == null
          ? '<span class="hr-muted">—</span>'
          : esc(String(d.potencial) + (d.potencialFaixa ? ' · ' + d.potencialFaixa : ''))) + '</td>'
        + '<td>' + chipsAtributos(d.atributos) + '</td>'
        + '<td class="hr-eq-val">' + (d.itensEq.length ? esc(d.itensEq.join(', ')) : '<span class="hr-muted">—</span>') + '</td>'
        + '<td class="hr-conta"><b>' + esc(d.nick || '—') + '</b><small>' + esc(d.conta) + '</small></td>'
        + '</tr>';
    });
    el.tb.innerHTML = linhas.join('');
  }

  /* ------------------------------ CSV ------------------------------ */

  /** monta o CSV do resultado filtrado */
  function csvAtual() {
    const lista = ordenar(estado.herois.filter(filtro));
    const cab = ['Raridade', 'Herói', 'Poder', 'Potencial', 'Faixa', 'Atributo principal', 'Itens equipados', 'Nick', 'Conta'];
    const linhas = [cab.join(';')];
    for (const d of lista) {
      const cel = [
        d.raridade,
        d.nome,
        (d.poderAprox ? '~' : '') + d.poder,
        d.potencial == null ? '' : d.potencial,
        d.potencialFaixa,
        d.principalCurto,
        d.itensEq.join(' | '),
        d.nick,
        d.conta,
      ];
      linhas.push(cel.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(';'));
    }
    return '\ufeff' + linhas.join('\r\n');
  }

  async function exportarCsv() {
    if (!estado.herois.length) return toast('Nenhum herói para exportar', 'erro');
    const n = Number(el.nRes ? el.nRes.textContent : 0) || 0;
    try {
      const resultado = await window.launcher.viExportFile({ nome: 'valor-herois-filtrados.csv', conteudo: csvAtual() });
      if (resultado && resultado.salvo) toast(`CSV salvo (${n} herói(s)) em ${resultado.caminho}`);
      else if (resultado && resultado.motivo === 'cancelado') toast('Exportação cancelada');
      else toast(resultado && resultado.motivo ? 'Exportação: ' + resultado.motivo : 'Exportação falhou', 'erro');
    } catch (err) {
      console.warn('[herois] export CSV falhou:', err && err.message);
      toast('Falha ao exportar CSV', 'erro');
    }
  }

  /* ------------------------------ visões e eventos ------------------------------ */

  function visaoHerois() {
    return document.body.dataset.view === 'herois';
  }

  function trocar(destino) {
    if (window.__viAudit && typeof window.__viAudit.trocarVisao === 'function') {
      window.__viAudit.trocarVisao(destino);
      return;
    }
    // fallback caso o painel de auditoria não tenha carregado: troca à mão
    document.body.dataset.view = ['itens', 'herois', 'audit'].includes(destino) ? destino : 'grid';
    view.hidden = destino !== 'herois';
    const auditView = document.getElementById('auditView');
    if (auditView) auditView.hidden = destino !== 'audit';
    const itensView = document.getElementById('itensView');
    if (itensView) itensView.hidden = destino !== 'itens';
    btnHerois.classList.toggle('is-active', destino === 'herois');
    btnHerois.setAttribute('aria-pressed', destino === 'herois' ? 'true' : 'false');
    window.dispatchEvent(new Event('resize'));
  }

  btnHerois.addEventListener('click', () => trocar(visaoHerois() ? 'grid' : 'herois'));
  el.btnBack?.addEventListener('click', () => trocar('grid'));

  document.addEventListener('vi:view', (evento) => {
    if (evento.detail && evento.detail.view === 'herois') {
      if (!estado.carregado) void carregar();
      setTimeout(() => el.search?.focus(), 0);
    }
  });

  // contas novas/chamadas das abas quando a página está aberta
  if (window.launcher && typeof window.launcher.onViAuditoriaAtualizada === 'function') {
    try {
      window.launcher.onViAuditoriaAtualizada(() => {
        if (visaoHerois() && estado.carregado) void carregar();
      });
    } catch (err) {
      console.warn('[herois] sem canal de atualização automática:', err && err.message);
    }
  }

  el.search?.addEventListener('input', () => {
    estado.q = el.search.value.trim().toLowerCase();
    render();
  });
  el.pot?.addEventListener('change', () => {
    estado.potMin = Number(el.pot.value) || 0;
    render();
  });
  el.eq?.addEventListener('change', () => {
    estado.eq = el.eq.checked;
    render();
  });
  el.ordem?.addEventListener('change', () => {
    estado.ordem = el.ordem.value;
    render();
  });
  el.btnFav?.addEventListener('click', () => {
    estado.fav = !estado.fav;
    el.btnFav.classList.toggle('on', estado.fav);
    render();
  });
  el.btnLimpar?.addEventListener('click', () => {
    estado.q = '';
    estado.rara = '';
    estado.atrib = '';
    estado.potMin = 0;
    estado.eq = false;
    estado.fav = false;
    estado.ordem = 'rele';
    marcarFiltrosNaTela();
    render();
  });
  el.btnCsv?.addEventListener('click', () => void exportarCsv());

  // favoritar direto na linha (delegação: a tabela é re-renderizada a cada filtro)
  el.tb?.addEventListener('click', (evento) => {
    const btn = evento.target.closest('.hr-star');
    if (!btn || !btn.dataset.k) return;
    if (favs[btn.dataset.k]) delete favs[btn.dataset.k];
    else favs[btn.dataset.k] = true;
    salvarFavs();
    render();
  });

  // começa com a tabela vazia e a contagem zerada
  render();

  /* gancho de teste/diagnóstico (mesmo padrão do panel: window.__painelDebug) */
  window.__viHerois = { estado, csvAtual, totalFavs, visaoHerois, recarregar: () => void carregar() };
})();