/* Hook validado (userscript "VALOR IDLE auto"): expõe window.__VI a partir do bundle do jogo.
   Tem de rodar em document-start, antes do script grande do jogo ser anexado.
   A lógica é a do userscript validado; só a lista NAMES ganhou, no fim, funções de LEITURA do jogo
   (nomes de itens, linhas de efeito, cálculo de atributos) usadas pela auditoria. */
(function () {
  'use strict';
  if (window.__viHookInstalado) return;
  window.__viHookInstalado = true;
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
