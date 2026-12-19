/* Página "Buscar itens" (Supremo & Mítico) do Valor Idle.
 *
 * Coloca num só lugar todos os itens míticos/supremos que a auditoria já leu
 * nas contas, com busca, filtros (raridade, conjunto, slot, status, equipado),
 * favoritos no navegador e export CSV do resultado filtrado.
 *
 * Os itens vêm do mesmo `valor-auditoria.json` do painel Auditoria (IPC vi:get)
 * — não existe arquivo separado nem botão de import: auditar a conta no painel
 * é o que alimenta esta página, e ela atualiza sozinha quando uma aba grava
 * algo novo (vi:auditoria-atualizada).
 *
 * Continua os favoritos da página standalone gerada da auditoria: mesmo
 * localStorage (`valor_idle_favoritos_v1`) e mesmo formato de chave
 * ([conta, nome, slot, refino, raridade, linhas].join('|')).
 */
(() => {
  'use strict';

  const view = document.getElementById('itensView');
  const btnItens = document.getElementById('btnItens');
  if (!view || !btnItens) return;

  const el = {
    subtitle: document.getElementById('itSubtitle'),
    search: document.getElementById('itSearch'),
    rara: document.getElementById('itFiltRara'),
    conj: document.getElementById('itFiltConj'),
    slot: document.getElementById('itFiltSlot'),
    st: document.getElementById('itFiltSt'),
    eq: document.getElementById('itFiltEq'),
    nRes: document.getElementById('itNRes'),
    nTot: document.getElementById('itNtot'),
    nFav: document.getElementById('itNfFav'),
    btnFav: document.getElementById('itBtnFav'),
    btnLimpar: document.getElementById('itBtnLimpar'),
    ordem: document.getElementById('itOrdem'),
    tb: document.getElementById('itTb'),
    btnCsv: document.getElementById('btnItensCsv'),
    btnBack: document.getElementById('btnItensBack'),
  };

  const ST = {
    atk: { c: 'Atq', n: 'Ataque' },
    def: { c: 'Def', n: 'Defesa' },
    as: { c: 'VAT', n: 'Vel. de Ataque' },
    crit: { c: 'Crit', n: 'Crítico' },
    ms: { c: 'VMo', n: 'Vel. de Movimento' },
    sup: { c: 'Sup', n: 'Suporte' },
  };

  /* Status de efeito de Capacete (efeitos `md`) e Acessório (efeitos `idl`): o jogo
   * não guarda número fixo nesses slots, e sim linhas de efeito — por isso eles são
   * reconhecidos pelo texto da linha (o mesmo que o jogo mostra no tooltip). */
  const EFEITOS = [
    { chave: 'pder', rotulo: 'Pder', titulo: 'Poder das habilidades', re: /poder das habilidades/i },
    { chave: 'rec', rotulo: 'Rec', titulo: 'Recarga das habilidades', re: /recarga das habilidades/i },
    { chave: 'golpes', rotulo: 'Golpes', titulo: 'Golpes/alvos extras', re: /golpes\s*\/?\s*alvos extras/i },
    { chave: 'dcrit', rotulo: 'D Crit', titulo: 'Dano crítico', re: /dano cr[ií]tico/i },
    { chave: 'rvid', rotulo: 'R Vid', titulo: 'Roubo de vida', re: /roubo de vida/i },
    { chave: 'curas', rotulo: 'Curas', titulo: 'Força de cura', re: /curas curam/i },
  ];
  const EF_CHAVE = new Set(EFEITOS.map((e) => e.chave));

  /** primeiro número da linha: "+54,5%" / "-22,3%" / "+4" / "10,8%" */
  function numeroDaLinha(texto) {
    const m = String(texto).match(/[+-]?\d+(?:[.,]\d+)?\s*%?/);
    return m ? m[0].trim() : '';
  }

  /** quais status de efeito (Capacete/Acessório) a linha de texto descreve */
  function extrairEfeitos(linhasTexto) {
    const efeitos = {};
    for (const texto of linhasTexto) {
      for (const ef of EFEITOS) {
        if (ef.re.test(texto)) efeitos[ef.chave] = numeroDaLinha(texto);
      }
    }
    return efeitos;
  }

  const FAV_STORAGE = 'valor_idle_favoritos_v1';

  let favs = {};
  try { favs = JSON.parse(localStorage.getItem(FAV_STORAGE) || '{}') || {}; } catch (e) { favs = {}; }

  const estado = {
    registros: [],
    itens: [],
    atualizadoEm: null,
    carregado: false,
    q: '',
    rara: '',
    conj: '',
    slot: '',
    st: {},
    eq: false,
    fav: false,
  };

  function salvarFavs() { try { localStorage.setItem(FAV_STORAGE, JSON.stringify(favs)); } catch (e) {} }
  function totalFavs() { let n = 0; for (const k in favs) if (favs[k]) n += 1; return n; }
  function favKey(d) { return [d.conta, d.nome, d.slot, d.refino, d.raridade, d.linhas].join('|'); }

  let timerToast = 0;
  function toast(mensagem, tipo = 'ok') {
    let caixa = document.getElementById('itToast');
    if (!caixa) {
      caixa = document.createElement('div');
      caixa.id = 'itToast';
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

  /* ------------------------------ dados ------------------------------ */

  /**
   * Achata os registros da auditoria numa lista de itens (só míticos 5 e supremos 6),
   * no formato da página standalone: conta/nick/nome/slot/slotNome/conjunto/refino/
   * raridade/st/linhas (string com " | ")/equipado/bloqueado.
   */
  function montarItens(registros) {
    const lista = [];
    for (const reg of registros) {
      if (!reg || typeof reg !== 'object') continue;
      const conta = reg.email || '';
      const nick = reg.nick || '';
      const itens = Array.isArray(reg.itens) ? reg.itens : [];
      for (const item of itens) {
        if (!item || typeof item !== 'object' || !item.nome) continue;
        const r = Number(item.r) || 0;
        if (r < 5) continue;
        const linhasTexto = (Array.isArray(item.linhas) ? item.linhas : [])
          .map((l) => (l && (l.texto || l.valor)) ? String(l.texto || l.valor) : '')
          .filter(Boolean);
        lista.push({
          conta,
          nick,
          nome: String(item.nome),
          slot: item.slot || '',
          slotNome: item.slotNome || item.slot || '',
          conjunto: item.conjunto || '',
          refino: Number(item.refino) || 0,
          raridade: item.raridade || (r === 6 ? 'Supremo' : 'Mítico'),
          st: item.st && typeof item.st === 'object' ? item.st : {},
          efeitos: extrairEfeitos(linhasTexto),
          linhas: linhasTexto.join(' | '),
          equipado: item.equipadoEm || '',
          bloqueado: !!item.bloqueado,
        });
      }
    }
    return lista;
  }

  function aplicar({ registros, atualizadoEm }) {
    estado.registros = registros;
    estado.atualizadoEm = atualizadoEm;
    estado.itens = montarItens(registros);
    montarFiltros(); // metadados dos filtros (conjuntos/slots/raridades) vêm dos dados
    estado.carregado = true;
    atualizarTitulo();
    render();
  }

  async function carregar() {
    try {
      const dados = await window.launcher.viGet();
      aplicar({ registros: dados && Array.isArray(dados.registros) ? dados.registros : [], atualizadoEm: dados && dados.atualizadoEm });
      if (!estado.itens.length && !estado.registros.length) {
        toast('Nenhuma conta auditada ainda — audite no painel Auditoria', 'erro');
      }
    } catch (err) {
      console.warn('[itens] falha ao carregar a auditoria:', err && err.message);
      if (el.subtitle) el.subtitle.textContent = 'Falha ao carregar a auditoria salva';
    }
  }

  function atualizarTitulo() {
    if (!el.subtitle) return;
    const n = estado.itens.length;
    const comItens = new Set(estado.itens.map((d) => d.conta)).size;
    const nSup = estado.itens.filter((d) => d.raridade === 'Supremo').length;
    if (!n) {
      el.subtitle.textContent = estado.registros.length
        ? `Nenhum item Supremo/Mítico lido ainda em ${estado.registros.length} conta(s) auditada(s)`
        : 'Nenhum dado carregado';
      return;
    }
    el.subtitle.textContent = `${n} item(ns) lido(s) em ${comItens} conta(s) · ${nSup} supremo(s) · ${n - nSup} mítico(s)`;
  }

  /* ------------------------------ filtros ------------------------------ */

  function chipFil(container, opcoes, chave) {
    if (!container) return;
    container.innerHTML = '';
    for (const op of opcoes) {
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'it-chip' + (op.cls ? ' ' + op.cls : '');
      c.textContent = op.label + (op.count !== undefined ? ' (' + op.count + ')' : '');
      c.dataset.v = op.valor;
      c.setAttribute('aria-pressed', op.valor !== '' && op.valor === estado[chave] ? 'true' : 'false');
      c.addEventListener('click', () => {
        const ligado = op.valor === estado[chave];
        for (const outro of container.querySelectorAll('.it-chip')) {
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
    const nSup = estado.itens.filter((d) => d.raridade === 'Supremo').length;
    const nMit = estado.itens.length - nSup;
    chipFil(el.rara, [
      { label: 'Todas', valor: '' },
      { label: 'Supremo', valor: 'Supremo', cls: 'c-sup', count: nSup },
      { label: 'Mítico', valor: 'Mítico', cls: 'c-mit', count: nMit },
    ], 'rara');

    const porConj = {};
    for (const d of estado.itens) if (d.conjunto) porConj[d.conjunto] = (porConj[d.conjunto] || 0) + 1;
    const opConj = [{ label: 'Todos', valor: '' }];
    Object.keys(porConj).sort((a, b) => a.localeCompare(b, 'pt')).forEach((conj) => {
      opConj.push({ label: conj, valor: conj, count: porConj[conj] });
    });
    chipFil(el.conj, opConj, 'conj');

    if (el.slot) {
      const porSlot = {};
      for (const d of estado.itens) if (d.slotNome) porSlot[d.slotNome] = (porSlot[d.slotNome] || 0) + 1;
      const anterior = el.slot.value;
      el.slot.innerHTML = '<option value="">Todos</option>';
      Object.keys(porSlot).sort().forEach((s) => {
        const o = document.createElement('option');
        o.value = s;
        o.textContent = s + ' (' + porSlot[s] + ')';
        el.slot.appendChild(o);
      });
      if (porSlot[anterior]) el.slot.value = anterior;
    }

    if (el.st) {
      el.st.innerHTML = '';
      const adicionar = (rotulo, titulo, chave, clsExtra) => {
        const c = document.createElement('button');
        c.type = 'button';
        c.className = 'it-chip' + (clsExtra ? ' ' + clsExtra : '');
        c.textContent = rotulo;
        c.dataset.k = chave;
        if (titulo) c.title = titulo;
        c.setAttribute('aria-pressed', estado.st[chave] ? 'true' : 'false');
        c.addEventListener('click', () => {
          if (estado.st[chave]) { delete estado.st[chave]; c.classList.remove('on'); c.setAttribute('aria-pressed', 'false'); }
          else { estado.st[chave] = true; c.classList.add('on'); c.setAttribute('aria-pressed', 'true'); }
          render();
        });
        el.st.appendChild(c);
        return c;
      };
      const nSt = {};
      const nEf = {};
      for (const d of estado.itens) {
        for (const k in d.st) nSt[k] = (nSt[k] || 0) + 1;
        for (const k in d.efeitos) nEf[k] = (nEf[k] || 0) + 1;
      }
      for (const k of Object.keys(ST)) {
        const c = adicionar(ST[k].c, ST[k].n, k);
        c.textContent = ST[k].c + ' (' + (nSt[k] || 0) + ')';
      }
      for (const ef of EFEITOS) {
        const c = adicionar(ef.rotulo, ef.titulo, ef.chave, 'it-chip-ef');
        c.textContent = ef.rotulo + ' (' + (nEf[ef.chave] || 0) + ')';
      }
    }
    // reaplica o estado na tela depois que as opções foram reconstruídas
    marcarFiltrosNaTela();
  }

  function marcarFiltrosNaTela() {
    if (el.rara) for (const c of el.rara.querySelectorAll('.it-chip')) {
      const on = estado.rara !== '' && c.dataset.v === estado.rara;
      c.classList.toggle('on', on);
      c.setAttribute('aria-pressed', String(on));
    }
    if (el.conj) for (const c of el.conj.querySelectorAll('.it-chip')) {
      const on = estado.conj !== '' && c.dataset.v === estado.conj;
      c.classList.toggle('on', on);
      c.setAttribute('aria-pressed', String(on));
    }
    if (el.st) for (const c of el.st.querySelectorAll('.it-chip')) {
      const on = !!estado.st[c.dataset.k];
      c.classList.toggle('on', on);
      c.setAttribute('aria-pressed', String(on));
    }
    if (el.search) el.search.value = estado.q;
    if (el.slot) el.slot.value = estado.slot;
    if (el.eq) el.eq.checked = estado.eq;
    if (el.btnFav) el.btnFav.classList.toggle('on', estado.fav);
  }

  /* ------------------------------ render ------------------------------ */

  function filtro(d) {
    if (estado.fav && !favs[favKey(d)]) return false;
    if (estado.rara && d.raridade !== estado.rara) return false;
    if (estado.conj && d.conjunto !== estado.conj) return false;
    if (estado.slot && d.slotNome !== estado.slot) return false;
    const sts = Object.keys(estado.st);
    for (const k of sts) {
      // status numérico fica em st; efeito de Capacete/Acessório fica nas linhas de texto
      if (EF_CHAVE.has(k)) { if (!d.efeitos[k]) return false; }
      else if (!(k in d.st)) return false;
    }
    if (estado.eq && !d.equipado) return false;
    if (estado.q) {
      const alvo = (d.nome + ' ' + d.conjunto + ' ' + d.slotNome + ' ' + d.nick + ' ' + d.conta + ' ' + d.linhas).toLowerCase();
      if (alvo.indexOf(estado.q) === -1) return false;
    }
    return true;
  }

  function ordenar(v) {
    const modo = el.ordem ? el.ordem.value : 'reto';
    v.sort((a, b) => {
      if (modo === 'nome') return a.nome.localeCompare(b.nome, 'pt');
      if (modo === 'conj') return a.conjunto.localeCompare(b.conjunto, 'pt') || a.nome.localeCompare(b.nome, 'pt');
      if (modo === 'conta') return a.nick.localeCompare(b.nick, 'pt') || a.nome.localeCompare(b.nome, 'pt');
      const ra = a.raridade === 'Supremo' ? 0 : 1;
      const rb = b.raridade === 'Supremo' ? 0 : 1;
      if (ra !== rb) return ra - rb;
      return a.nome.localeCompare(b.nome, 'pt');
    });
  }

  function render() {
    const lista = estado.itens.filter(filtro);
    ordenar(lista);
    if (el.nRes) el.nRes.textContent = String(lista.length);
    if (el.nTot) el.nTot.textContent = String(estado.itens.length);
    if (el.nFav) el.nFav.textContent = String(totalFavs());
    const tb = el.tb;
    if (!tb) return;

    if (!lista.length) {
      if (!estado.itens.length && !estado.registros.length) {
        // nenhuma conta auditada ainda: vazio com caminho de saída
        tb.innerHTML = '<tr><td colspan="8"><div class="it-vazio-bloco">'
          + '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>'
          + '<b>Nenhum item Supremo/Mítico ainda</b>'
          + '<span>Audite as contas no painel Auditoria — os itens lidos aparecem aqui sozinhos, com atualização automática.</span>'
          + '<button type="button" class="btn-mini it-vazio-acao">Abrir Auditoria</button>'
          + '</div></td></tr>';
        const acao = tb.querySelector('.it-vazio-acao');
        if (acao) acao.addEventListener('click', () => trocar('audit'));
        return;
      }
      let msg;
      if (!estado.itens.length) msg = 'Nenhum item Supremo/Mítico lido nestas contas ainda';
      else if (estado.fav) msg = 'Nenhum item favoritado corresponde aos filtros.';
      else msg = 'Nenhum item corresponde aos filtros.';
      tb.innerHTML = '<tr><td colspan="8" class="it-vazio">' + esc(msg) + '</td></tr>';
      return;
    }

    let html = '';
    for (const d of lista) {
      const cls = d.raridade === 'Supremo' ? 'it-rara it-rara-sup' : 'it-rara it-rara-mit';
      const fk = favKey(d);
      const isF = !!favs[fk];
      let ch = '';
      for (const k in ST) if (k in d.st) ch += '<span class="it-st">' + ST[k].c + ' +' + d.st[k] + '</span>';
      for (const ef of EFEITOS) if (d.efeitos[ef.chave]) {
        ch += '<span class="it-st it-st-ef" title="' + esc(ef.titulo) + '">' + ef.rotulo + ' ' + esc(d.efeitos[ef.chave]) + '</span>';
      }
      if (!ch) ch = '<span class="it-st it-st-nenhum">sem numéricos</span>';
      const blq = d.bloqueado ? ' <span class="it-lock">🔒</span>' : '';
      const eq = d.equipado ? '<span class="it-eq-val">' + esc(d.equipado) + '</span>' : '<span class="it-ref">—</span>';
      html += '<tr>'
        + '<td><button class="it-star' + (isF ? ' on' : '') + '" title="Favoritar" data-f="' + esc(fk) + '">' + (isF ? '★' : '☆') + '</button></td>'
        + '<td class="' + cls + '">' + esc(d.raridade) + '</td>'
        + '<td><span class="it-nome">' + esc(d.nome) + '</span>' + blq + '<div class="it-lin">' + esc(d.linhas) + '</div></td>'
        + '<td>' + (d.conjunto ? '<span class="it-conj">' + esc(d.conjunto) + '</span> ' : '') + esc(d.slotNome) + '</td>'
        + '<td>' + ch + '</td>'
        + '<td class="it-ref">' + (d.refino > 0 ? '+' + d.refino : '—') + '</td>'
        + '<td>' + eq + '</td>'
        + '<td class="it-conta"><b>' + esc(d.nick) + '</b><br>' + esc(d.conta) + '</td>'
        + '</tr>';
    }
    tb.innerHTML = html;
    for (const b of tb.querySelectorAll('.it-star')) {
      b.addEventListener('click', () => {
        const k = b.dataset.f;
        if (favs[k]) { delete favs[k]; b.classList.remove('on'); b.textContent = '☆'; }
        else { favs[k] = true; b.classList.add('on'); b.textContent = '★'; }
        salvarFavs();
        if (estado.fav) render();
        else if (el.nFav) el.nFav.textContent = String(totalFavs());
      });
    }
  }

  /* ------------------------------ ações ------------------------------ */

  function limpar() {
    estado.q = '';
    estado.rara = '';
    estado.conj = '';
    estado.slot = '';
    estado.st = {};
    estado.eq = false;
    marcarFiltrosNaTela();
    render();
  }

  /** monta o CSV do resultado filtrado (mesma coluna da página standalone) */
  function csvAtual() {
    const lista = estado.itens.filter(filtro);
    ordenar(lista);
    const cab = ['Raridade', 'Item', 'Slot', 'Conjunto', 'Refino', 'Ataque', 'Defesa', 'Vel.Ataque', 'Critico', 'Vel.Movimento', 'Suporte', 'EquipadoEm', 'Nick', 'Conta', 'Linhas'];
    const linhas = [cab.join(';')];
    for (const d of lista) {
      const cel = [d.raridade, d.nome, d.slotNome, d.conjunto, d.refino,
        d.st.atk != null ? d.st.atk : '', d.st.def != null ? d.st.def : '', d.st.as != null ? d.st.as : '',
        d.st.crit != null ? d.st.crit : '', d.st.ms != null ? d.st.ms : '', d.st.sup != null ? d.st.sup : '',
        d.equipado, d.nick, d.conta, d.linhas];
      linhas.push(cel.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(';'));
    }
    return '\ufeff' + linhas.join('\r\n');
  }

  async function exportarCsv() {
    if (!estado.itens.length) return toast('Nenhum item para exportar', 'erro');
    const n = Number(el.nRes.textContent) || 0;
    try {
      const resultado = await window.launcher.viExportFile({ nome: 'valor-itens-filtrados.csv', conteudo: csvAtual() });
      if (resultado && resultado.salvo) toast(`CSV salvo (${n} item(ns)) em ${resultado.caminho}`);
      else if (resultado && resultado.motivo === 'cancelado') toast('Exportação cancelada');
      else toast(resultado && resultado.motivo ? 'Exportação: ' + resultado.motivo : 'Exportação falhou', 'erro');
    } catch (err) {
      console.warn('[itens] export CSV falhou:', err && err.message);
      toast('Falha ao exportar CSV', 'erro');
    }
  }

  /* ------------------------------ visões e eventos ------------------------------ */

  function visaoItens() {
    return document.body.dataset.view === 'itens';
  }

  function trocar(destino) {
    if (window.__viAudit && typeof window.__viAudit.trocarVisao === 'function') {
      window.__viAudit.trocarVisao(destino);
      return;
    }
    // fallback caso o painel de auditoria não tenha carregado: troca à mão
    document.body.dataset.view = destino === 'itens' ? 'itens' : 'grid';
    view.hidden = destino !== 'itens';
    const auditView = document.getElementById('auditView');
    if (auditView) auditView.hidden = true;
    btnItens.classList.toggle('is-active', destino === 'itens');
    btnItens.setAttribute('aria-pressed', destino === 'itens' ? 'true' : 'false');
    window.dispatchEvent(new Event('resize'));
  }

  btnItens.addEventListener('click', () => trocar(visaoItens() ? 'grid' : 'itens'));
  el.btnBack?.addEventListener('click', () => trocar('grid'));

  document.addEventListener('vi:view', (evento) => {
    if (evento.detail && evento.detail.view === 'itens') {
      if (!estado.carregado) void carregar();
      setTimeout(() => el.search?.focus(), 0);
    }
  });

  // contas novas/chamadas das abas quando a página está aberta
  if (window.launcher && typeof window.launcher.onViAuditoriaAtualizada === 'function') {
    try {
      window.launcher.onViAuditoriaAtualizada(() => {
        if (visaoItens() && estado.carregado) void carregar();
      });
    } catch (err) {
      console.warn('[itens] sem canal de atualização automática:', err && err.message);
    }
  }

  el.search?.addEventListener('input', () => {
    estado.q = el.search.value.trim().toLowerCase();
    render();
  });
  el.slot?.addEventListener('change', () => {
    estado.slot = el.slot.value;
    render();
  });
  el.eq?.addEventListener('change', () => {
    estado.eq = el.eq.checked;
    render();
  });
  el.ordem?.addEventListener('change', () => render());
  el.btnFav?.addEventListener('click', () => {
    estado.fav = !estado.fav;
    el.btnFav.classList.toggle('on', estado.fav);
    render();
  });
  el.btnLimpar?.addEventListener('click', limpar);
  el.btnCsv?.addEventListener('click', () => void exportarCsv());

  // começa com a tabela vazia e a contagem zerada
  render();

  /* gancho de teste/diagnóstico (mesmo padrão do panel: window.__painelDebug) */
  window.__viItens = { estado, csvAtual, totalFavs, visaoItens, recarregar: () => void carregar() };
})();
