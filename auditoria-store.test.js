const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarStore, mesclarRegistro } = require('./auditoria-store.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-store-'));
const store = criarStore(dir);

const conta = (extra = {}) => ({
  email: 'conta@buslink24.com',
  pw: 'senha123',
  nick: 'ShadowWolf77',
  criadoEm: 1000,
  atualizadoEm: 1000,
  status: 'ruim',
  miticos: { itens: 1, herois: 0, total: 1 },
  supremos: { itens: 0, herois: 0, total: 0 },
  ...extra,
});

// 1) primeiro import
let r = store.mesclar([conta(), conta({ email: 'b@buslink24.com', nick: 'B', uid: 'U2' })]);
assert.deepStrictEqual(r.resumo, { adicionados: 2, atualizados: 0, ignorados: 0, total: 2 });
assert.ok(fs.existsSync(store.arquivo), 'arquivo criado');

// 2) mesmo arquivo de novo -> nada novo, nada duplicado
r = store.mesclar([conta(), conta({ email: 'b@buslink24.com', nick: 'B', uid: 'U2' })]);
assert.deepStrictEqual(r.resumo, { adicionados: 0, atualizados: 2, ignorados: 0, total: 2 });

// 3) registro pendente (sem uid) que depois ganha uid = mesma conta, uma linha só
store.limpar();
store.mesclar([conta({ criadoEm: null, atualizadoEm: 2000, status: 'pendente' })]);
r = store.mesclar([conta({ uid: 'U9', atualizadoEm: 3000, status: 'boa', supremos: { itens: 1, herois: 1, total: 2 } })]);
assert.strictEqual(r.resumo.total, 1, 'não duplicou ao ganhar uid');
assert.strictEqual(r.registros[0].uid, 'U9');
assert.strictEqual(r.registros[0].status, 'boa');

// 4) versão mais nova sem heróis não apaga os heróis já lidos
store.limpar();
store.mesclar([conta({ uid: 'U1', atualizadoEm: 1000, herois: [{ id: 7, nome: 'Brax', r: 6 }] })]);
r = store.mesclar([conta({ uid: 'U1', atualizadoEm: 2000, status: 'boa' })]);
assert.strictEqual(r.registros[0].herois.length, 1, 'heróis preservados');
assert.strictEqual(r.registros[0].status, 'boa', 'campos novos aplicados');

// 5) versão antiga chegando depois não sobrescreve o que é mais novo, mas completa o que falta
store.limpar();
store.mesclar([{ email: 'conta@buslink24.com', uid: 'U1', nick: 'Novo', atualizadoEm: 5000 }]);
r = store.mesclar([{ email: 'conta@buslink24.com', uid: 'U1', nick: 'Velho', pw: 'senhaAntiga', atualizadoEm: 1000, herois: [{ id: 1, nome: 'Naja' }] }]);
assert.strictEqual(r.registros[0].nick, 'Novo', 'campo novo não é sobrescrito por dado antigo');
assert.strictEqual(r.registros[0].pw, 'senhaAntiga', 'campo só existente na versão antiga é aproveitado');
assert.strictEqual(r.registros[0].herois.length, 1, 'heróis da versão antiga são aproveitados');

// 6) remover por uid e por e-mail
store.limpar();
store.mesclar([conta({ uid: 'U1' }), conta({ email: 'b@buslink24.com', uid: 'U2' })]);
r = store.remover(['U1', 'b@buslink24.com']);
assert.strictEqual(r.registros.length, 0, 'removeu pelos dois critérios');

// 7) limpar
store.mesclar([conta()]);
assert.strictEqual(store.limpar().registros.length, 0);
assert.deepStrictEqual(store.ler().registros, []);

// 8) arquivo corrompido não derruba o painel e a próxima escrita recupera
fs.writeFileSync(store.arquivo, '{lixo', 'utf8');
const lido = store.ler();
assert.deepStrictEqual(lido.registros, [], 'arquivo ilegível vira lista vazia');
assert.strictEqual(lido.ilegivel, true, 'sinaliza arquivo ilegível');
r = store.mesclar([conta()]);
assert.strictEqual(r.registros.length, 1, 'grava de novo depois do arquivo corrompido');

// 9) registros sem uid nem e-mail são ignorados
r = store.mesclar([{ nick: 'sem nada' }, null, conta({ email: 'c@buslink24.com' })]);
assert.strictEqual(r.resumo.ignorados, 2);
assert.deepStrictEqual(r.resumo.total, 2);

// 10) mesclarRegistro direto, casos de borda
const antigo = { email: 'x@y', atualizadoEm: 10, herois: [{ nome: 'A' }] };
const novo = { email: 'x@y', atualizadoEm: 20, nick: 'Z' };
assert.strictEqual(mesclarRegistro(antigo, novo).herois.length, 1);
assert.strictEqual(mesclarRegistro(antigo, novo).nick, 'Z');
assert.strictEqual(mesclarRegistro({}, {}).email, undefined);

// 11) leitura pior de um herói não apaga os atributos já lidos
const comAtributos = {
  email: 'y@y',
  atualizadoEm: 100,
  herois: [
    { id: 7, nome: 'Brax', r: 6, poder: '2,1K', poderNumero: 2100, potencial: 96, potencialFaixa: 'Perfeito', atributos: { atk: { valor: 412, itens: 7, principal: true }, def: { valor: 320, itens: 18 } } },
    { id: 8, nome: 'Elyon', r: 5, potencial: 70 },
  ],
};
const leituraPior = {
  email: 'y@y',
  atualizadoEm: 200,
  herois: [
    { id: 7, nome: 'Brax', r: 6, atributos: null, erro: 'detalhe do herói não abriu' },
    { id: 9, nome: 'Zephyr', r: 6, atributos: { atk: { valor: 500 } } },
  ],
};
const juntos = mesclarRegistro(comAtributos, leituraPior);
assert.strictEqual(juntos.herois.length, 2, 'a lista nova manda');
assert.strictEqual(juntos.herois[0].atributos.atk.valor, 412, 'atributo sobrevive quando a nova leitura não trouxe');
assert.strictEqual(juntos.herois[0].potencial, 96, 'potencial sobrevive igual');
assert.strictEqual(juntos.herois[0].erro, 'detalhe do herói não abriu', 'o erro da leitura nova é mantido');
assert.strictEqual(juntos.herois[1].nome, 'Zephyr');
assert.strictEqual(juntos.herois[1].atributos.atk.valor, 500);
const semPerder = mesclarRegistro(leituraPior, comAtributos);
assert.strictEqual(semPerder.herois[0].atributos.atk.valor, 412, 'a versão mais nova (com atributos) vence');

// 12) cupons: mapa por código, sem perder o que já foi resgatado
const comCupons = { email: 'z@z', atualizadoEm: 10, cupons: { BETA3K: { r: 'ok', em: 1 }, VALOR: { r: 'ja-usado', msg: 'já foi usado', em: 2 } } };
const cuponsNovos = { email: 'z@z', atualizadoEm: 20, cupons: { VALOR: { r: 'ok', em: 3 }, BEMVINDOVLAD: { r: 'ok', em: 3 } } };
const mapaCupons = mesclarRegistro(comCupons, cuponsNovos).cupons;
assert.deepStrictEqual(Object.keys(mapaCupons).sort(), ['BEMVINDOVLAD', 'BETA3K', 'VALOR'], 'junta os códigos dos dois lados');
assert.strictEqual(mapaCupons.VALOR.r, 'ok', 'no código repetido vence o resultado mais novo');
assert.strictEqual(mapaCupons.BETA3K.r, 'ok', 'cupom antigo continua no arquivo');
assert.ok(!mesclarRegistro({ email: 'z@z' }, { email: 'z@z', cupons: null }).cupons, 'sem cupons não inventa mapa');

// 13) conta adicionada na mão: só e-mail e senha entram; o resto vem na primeira auditoria
store.limpar();
r = store.mesclar([{ email: 'Nova.Conta@buslink24.com', pw: 'segredo123', fonte: 'manual', criadoEm: 5000, atualizadoEm: 5000 }]);
assert.strictEqual(r.resumo.total, 1, 'a conta manual entrou');
assert.strictEqual(r.registros[0].email, 'Nova.Conta@buslink24.com');
assert.strictEqual(r.registros[0].pw, 'segredo123', 'a senha fica guardada para o login');
assert.strictEqual(r.registros[0].fonte, 'manual');
assert.ok(!r.registros[0].contagens, 'ainda não tem dados do jogo');

// digitar a mesma conta de novo (senha trocada) não cria uma segunda linha
r = store.mesclar([{ email: 'nova.conta@buslink24.com', pw: 'senhaNova', fonte: 'manual', atualizadoEm: 6000 }]);
assert.strictEqual(r.resumo.total, 1, 'mesmo e-mail (sem uid) é a mesma conta');
assert.strictEqual(r.registros[0].pw, 'senhaNova', 'a senha mais nova vence');

// na primeira auditoria o registro ganha uid, nick e heróis — e continua sendo a mesma conta
// (o save do jogo não tem a senha: a leitura chega sem ela, ou com ela vazia)
r = store.mesclar([conta({ email: 'nova.conta@buslink24.com', uid: 'U77', nick: 'NovaConta', atualizadoEm: 7000, pw: '', supremos: { itens: 1, herois: 0, total: 1 } })]);
assert.strictEqual(r.resumo.total, 1, 'a conta manual e a auditada são a mesma linha');
assert.strictEqual(r.registros[0].uid, 'U77');
assert.strictEqual(r.registros[0].nick, 'NovaConta');
assert.strictEqual(r.registros[0].pw, 'senhaNova', 'a senha digitada na mão não se perde na auditoria');
assert.strictEqual(r.registros[0].fonte, 'manual', 'a marca de "adicionada na mão" fica no arquivo');

fs.rmSync(dir, { recursive: true, force: true });
console.log('OK: store da auditoria — import idempotente, dedupe por uid/e-mail, heróis preservados, versão mais nova vence, remoção e recuperação de arquivo corrompido');
