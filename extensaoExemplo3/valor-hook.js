/* Hook validado (userscript "VALOR IDLE auto"): expõe window.__VI a partir do bundle do jogo.
   Tem de rodar em document-start, antes do script grande do jogo ser anexado.
   A lógica é a do userscript validado; só a lista NAMES ganhou, no fim, funções de LEITURA do jogo
   (nomes de itens, linhas de efeito, cálculo de atributos) usadas pela auditoria. */
(function () {
  'use strict';
  if (window.__viHookInstalado) return;
  window.__viHookInstalado = true;

  // O observer roda antes da pintura. O CSS também cobre as etapas que
  // precisam aguardar o servidor ou a animação do primeiro baú.
  var giftClass = 'vi-tutorial-gift';
  var chestSelector = '#modal:not(.hidden):has(#chestBtns)';
  var style = document.createElement('style');
  style.textContent =
    '#tut, #rrpOv, #nhOv, #modal:has(.tut-end), html.' + giftClass + ' ' + chestSelector +
    ' { visibility: hidden !important; pointer-events: none !important; }';
  var giftRetry = null;
  var giftChest = null;

  function skipOnboarding() {
    var root = document.documentElement;
    if (!root) return;
    if (!style.isConnected) root.appendChild(style);

    document.querySelector('#rrpOv [data-rr="x"]')?.click();
    var heroClose = document.querySelector('#nhOv [data-nh="skip"]');
    if (heroClose) {
      // O primeiro clique pode apenas pular a animação do anúncio.
      heroClose.click();
      if (heroClose.isConnected) heroClose.click();
    }

    var tutorial = document.querySelector('#tut:not([hidden])');
    var gift = tutorial?.querySelector('.tut-card:has(.tut-gift) [data-tut="next"]');
    if (gift && giftRetry === null) {
      root.classList.add(giftClass);
      giftRetry = setTimeout(function () {
        giftRetry = null;
        skipOnboarding();
      }, 15000);
      gift.click();
    } else if (tutorial && !gift) {
      var advance = tutorial.querySelector('[data-tut="skip"]')
        || tutorial.querySelector('.tut-go[data-tut="next"]');
      advance?.click();
    }

    if (root.classList.contains(giftClass)) {
      var chest = document.querySelector(chestSelector);
      var canvas = chest?.querySelector('#chestCv');
      if (canvas && canvas !== giftChest) {
        giftChest = canvas;
        clearTimeout(giftRetry);
        giftRetry = null;
        canvas.click();
      }
      if (giftChest && !chest) giftChest = null;
      if (!chest && !document.querySelector('#tut:not([hidden]) .tut-gift')) {
        root.classList.remove(giftClass);
        clearTimeout(giftRetry);
        giftRetry = null;
      }
      chest?.querySelector('#chestResult.tut-lock ~ #chestBtns [data-act="closeModal"]')?.click();
    }
    document.querySelector('#modal:not(.hidden) .tut-end [data-act="closeModal"]')?.click();
  }

  new MutationObserver(skipOnboarding).observe(document, {
    subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class']
  });
  skipOnboarding();

  var orig = Node.prototype.appendChild, armed = false;
  var LIVE = ['S','SESS','ACCT'];
  var NAMES = ['mkCall','rkCall','stPush','stOn','rkMode','openChestsNow','mkChestPrefetch','openChest','rollChest',
               'bpLvRaw','partyPower','invOn','vipOn','srvNow','stPos','saveCloud','saveLocal','mkSync','renderTop',
               'goldSrv','chestsSrv','fragSrv','openModal','toast','acctKey','saveKnown','stChestUse','stGoldUse',
               'S','SESS','ACCT','MKT','BAL','CHQ','CHESTS','CHEST_KEYS','SAVE_KEY','SAVE_EPOCH','GAME_VERSION',
               /* só leitura, para a auditoria usar as regras do próprio jogo */
               'itemLines','itemNm','rfLv','setKeyOf','SETS','heroCalc','heroPot','AGENTS','SLOT_NAME','STATS','RAR','inm',
               /* perfil/nick: o launcher usa isto para sair da tela "Escolha seu nick" */
               'nickMine','nickClaim','nickTaken','nickSuggest','nickCheck','nickNewCheck','nickModal','profEnter',
               'closeModal','renderAcct'];
  function arm(n) {
    return LIVE.indexOf(n) >= 0
      ? 'try{if(typeof ' + n + '!=="undefined"){o["' + n + '"]=function(){return ' + n + '};o.ok.push("' + n + '")}else{o.fail.push("' + n + '")}}catch(e){o.fail.push("' + n + '")}'
      : 'try{if(typeof ' + n + '!=="undefined"){o["' + n + '"]=' + n + ';o.ok.push("' + n + '")}else{o.fail.push("' + n + '")}}catch(e){o.fail.push("' + n + '")}';
  }
  Node.prototype.appendChild = function (el) {
    if (!armed && el && el.tagName === 'SCRIPT' && typeof el.textContent === 'string' && el.textContent.length > 200000) {
      armed = true; Node.prototype.appendChild = orig;
      var body = 'window.__VI=(function(){var o={ok:[],fail:[]};' + NAMES.map(arm).join('')
        + 'o.read=async function(c,i){var f=ACCT.fb;var d=await f.fs.getDoc(f.fs.doc(f.db,c,i));return d.exists()?d.data():null};'
        + 'console.log("[VI] expostos "+o.ok.length+"/' + NAMES.length + '"+(o.fail.length?" · falhou: "+o.fail.join(","):""));return o})();\n';
      try { el.textContent = el.textContent.replace(/\}\)\(\);[\s]*$/, body + '})();'); } catch (e) {}
    }
    return orig.apply(this, arguments);
  };
})();
