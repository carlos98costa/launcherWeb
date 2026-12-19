# Sample Launcher

Launcher leve (Electron) para abrir a mesma página de jogo em várias contas isoladas — sem perfil completo de Chrome/Firefox, sem extensões e sem sync.

## Como usar

```bash
npm install
npm start
```

## Gerar executável (Windows)

```bash
npm run build
```

Os arquivos saem em `dist/`:

| Arquivo | Uso |
|---------|-----|
| `GameWebLauncher-Portable-1.0.0.exe` | Portátil — rode sem instalar |
| `Game Web Launcher Setup 1.0.0.exe` | Instalador com atalhos |
| `win-unpacked/Game Web Launcher.exe` | Pasta descompactada do app |

1. Cole a URL do jogo na barra.
2. Em **Configurações** (engrenagem), defina quantas contas (1–9).
3. Clique em **Entrar em todas** — a página abre em todas as guias da grade.
4. Cada **Conta N** tem cookies próprios (`persist:account-N`), então dá para logar contas diferentes lado a lado.

## Controles

| Ação | Onde |
|------|------|
| Entrar em todas | Botão dourado da toolbar |
| Atualizar todas | Ícone de refresh |
| Limpar cookies/cache | Ícone de lixeira |
| Alternar quantidade (1→2→3→4→6→9) | Ícone de grade |
| Voltar / atualizar / tela cheia / limpar página | Barra de cada conta |
| Painel de auditoria | Botão **Auditoria** da toolbar |
| Buscar itens Supremo & Mítico | Botão **Itens** da toolbar |

## Painel de auditoria (Valor Idle)

O launcher injeta o **auditor** do Valor Idle nas abas abertas nesse jogo (como faz com o
PIW-QOL) e recebe o resultado no painel — sem Tampermonkey e sem copiar arquivo à mão.

| Onde | O que faz |
|------|-----------|
| **Auditoria** (toolbar) | Abre o painel; a grade de contas fica oculta enquanto ele está aberto |
| **▶ Abrir** (em cada conta) | Põe a conta numa aba livre do launcher, entra no jogo e preenche o login |
| **■ Parar** (em cada conta) | Audita a conta de novo (itens, heróis, contagens) e **só então** fecha a aba dela |
| **Filtro de leitura** | Isola quem auditar: sem itens lidos, sem heróis lidos, nunca auditadas, dados com +7 dias, sem uid |
| **Selecionar todas** | Marca o que está filtrado; a seleção **soma** ao trocar de filtro, então dá para montar o lote em etapas |
| **🎟 lista (N)** | Edita a lista de cupons do launcher (ela é enviada ao auditor em cada rodada) |
| **🎟 Resgatar cupons** | Passa **só os cupons que faltam** nas contas selecionadas — sem reauditar perfil/heróis/itens |
| **abas ao mesmo tempo** | Quantas contas auditar em paralelo, **sem limite** (padrão 1). O launcher reusa abas livres e cria as que faltarem |
| **↻ Auditar selecionadas** | Fila: cada conta numa aba própria — entra, audita, grava e fecha a aba (opcional) |
| **■ Parar fila** | Interrompe a fila depois da conta que está rodando |
| **🗂 Histórico** | O que aconteceu em cada rodada: tempo, resultado por conta, motivo da falha e os logs da aba |
| **📮 Coletar correio e abrir baús** | Roda só a coleta nas contas selecionadas (e ainda resgata os cupons que faltam) |
| **auditar já pegando correio e abrindo baús** | Ligado por padrão: a auditoria em massa, na mesma aba, pega todas as cartas do Correio, abre os baús e resgata os cupons pendentes |
| **Rodar 4 contas** / **Parar** | Comanda a maratona na aba em foco e mostra o passo atual ao vivo |

| **+ Conta** | Adiciona uma conta digitando **só e-mail e senha**; nick, uid, heróis, itens e a data de criação vêm na primeira auditoria |
| **Importar JSON** | Lê o arquivo exportado pelo auditor (roda antiga ou de outra máquina) |
| **Puxar das abas** | Relê o log salvo nas abas; isso também acontece sozinho ao abrir o painel |
| **Exportar JSON / CSV** | Backup com senhas (JSON) ou planilha sem senhas (CSV, com BOM para o Excel) |

O fluxo de auditoria em massa é: filtrar (ex.: *Ainda sem itens lidos*), **selecionar todas**,
repetir com outro filtro se quiser, escolher **quantas abas ao mesmo tempo** e **Auditar
selecionadas**. A fila mostra o progresso (`auditando 3/20 (4 em paralelo): Nick…`) e o
resultado (`fila: 20/20 auditada(s) · 4 abas ao mesmo tempo`).

Cada conta guarda **o que já resgatou**: o painel mostra `🎟 8/10` na linha e, na ficha, os 10
cupons com o resultado de cada um (`✓ resgatado`, `✕ já usado nesta conta`, `✕ código
inválido`, `· ainda não tentado`). O filtro **Faltam cupons** isola as contas antigas que ainda
não pegaram tudo, e **🎟 Resgatar cupons** roda a lista nelas — pulando o que já foi resgatado,
então um cupom novo só é tentado onde ele realmente falta. A lista fica no `config.json`
(`cupons`), editável pelo botão **🎟 lista (N)**.

### Conta barrada pela rede (limite de contas)

O Valor Idle só deixa **4 contas por rede** — a 5ª não carrega e o jogo mostra
**“LIMITE DE CONTAS NESTA REDE”** ("Esta rede já tem 4 contas do VALOR IDLE…"), junto do
enganoso *"Não deu para carregar seu progresso agora. Confira a internet e toque em Entrar
de novo."* O launcher reconhece esse aviso (lê o texto da própria tela, então funciona mesmo
antes de o auditor carregar) e **para na hora**, em vez de esperar o login inteiro:

- a tentativa termina na fase `limite de rede`, com o motivo guardado na conta (`limiteRede: true`);
- na lista o veredito fica **Limite de rede** (âmbar, separado de "Falhou") — tem filtro
  próprio em *veredito* e um cartão no topo quando existe alguma;
- o resumo da fila diz `… 2 com limite de rede` e o **Histórico** marca a conta com esse motivo;
- contas que já tinham sido barradas em rodadas antigas (com "BLOQUEADA: Esta rede já tem 4
  contas…" no motivo) aparecem assim automaticamente.

Só o aviso **explícito** conta como limite de rede: uma mensagem solta de "não deu para
carregar seu progresso" continua sendo falha comum, para não mascarar um problema de internet.

### Adicionar conta na mão

**+ Conta** pede apenas o e-mail (o login do jogo) e a senha. O resto — nick, uid, heróis,
atributos, potencial, itens e a data de criação — o launcher descobre sozinho na primeira
auditoria, lendo o save do jogo na aba da conta. A conta entra como "Sem veredito", já
marcada para auditar (dá para desmarcar no formulário), e digitar o mesmo e-mail de novo
não cria uma segunda linha: só atualiza a senha.

Como o save do jogo **não** devolve a senha nem a data de criação, a mesclagem protege
esses campos: uma leitura do jogo que chegue vazia (ou sem o campo) nunca apaga o que foi
digitado na mão. A senha fica no `valor-auditoria.json` (o **Exportar JSON** leva tudo,
como backup); o **Exportar CSV** não tem coluna de senha.

### Buscar itens (Supremo & Mítico)

O botão **Itens** da toolbar abre uma página que reúne, numa tabela só, todos os itens
míticos/supremos que a auditoria já leu nas contas. Não há arquivo separado nem import:
o que é lido no painel Auditoria aparece aqui, e a página se atualiza sozinha quando
qualquer aba grava algo novo.

| Onde | O que faz |
|------|-----------|
| **Itens** (toolbar) | Abre a página; a grade de contas fica oculta enquanto ela está aberta (como a Auditoria). Feche com **← Voltar** ou **Esc** |
| **Buscar** | Pelo nome do item, conjunto, slot, nick, conta ou linhas de efeito |
| **Raridade / Conjunto / Slot / Status (contém)** | Chips por raridade e conjunto, select de slot, chips de status — o filtro de status exige que o item tenha *todos* os marcados. Além dos numéricos (Atq/Def/VAT/Crit/VMo/Sup), há chips de **efeito** de Capacete/Acessório (Poder das habilidades, Recarga das habilidades, Golpes/alvos extras, dano crítico, roubo de vida, força de cura), lidos das linhas de efeito que o jogo mostra |
| **só itens equipados** | Mostra apenas itens que estão em algum herói |
| **⭐ Favoritos** | ★ em cada linha é salvo no navegador (os mesmos favoritos da página standalone gerada da auditoria); o botão filtra só os favoritados |
| **Baixar CSV** | Grava o resultado *filtrado* em planilha, pelo diálogo de salvar normal do launcher |

A linha traz raridade, item (com as linhas de efeito), conjunto + slot, os status
numéricos, refino, em qual herói está equipado e a conta. 🔒 = item bloqueado.

### Correio e baús (o que o jogo só faz pela tela)

Resgatar cupom **não** entrega nada direto: o prêmio vira carta no **Correio**, e os baús que
vêm nas cartas precisam ser abertos. O launcher faz as três coisas, na própria tela do jogo
(ele não expõe API nenhuma em `window` — nada de `__VI`):

| passo | como |
|---|---|
| Resgatar cupom | `#postCodeIn` + o botão *Resgatar* (`data-act="postCode"`) |
| Pegar o Correio | botão do HUD (`data-act="postOpen"`) → **Pegar tudo** (`data-act="postAll"`) |
| Abrir os baús | botão de baús (`data-act="hudChest"`) → **ABRIR 10** (`openAuto`) / *Abrir outro* (`openMany`) / *Abrir todos* (`openAllVip`, VIP) |

A resposta do jogo vem **só em aviso** (`#toasts .toast`, 3,6 s cada): "Código aceito! O prêmio
chegou no seu Correio.", "Você já usou esse código.", "Esse código já venceu.", "Esse código já
foi usado por todo mundo que podia.", "Muitos códigos errados. Espere 1 hora para tentar de novo.".
É por esse aviso que o launcher sabe o que aconteceu — e o que fica guardado por conta é o mapa
`{CÓDIGO: {r, msg, em}}`, mais `correio` (cartas/pegas) e `baus` (abertos, restantes, raridades,
heróis). A ficha da conta mostra tudo isso, e o Histórico também.

O **Histórico** guarda cada rodada (auditoria ou cupons) com: quando começou, quanto durou, quantas
contas deram certo, o que cada uma tinha (supremos, míticos, itens) e, para quem falhou, em que
fase parou (preparando → login → lendo → fechando), o motivo e **os logs da aba** (o `[VI aud]` do
auditor e o console do jogo). Cada conta tem um botão para copiar o diagnóstico inteiro, e a rodada
inteira também. O arquivo é `valor-historico.json`, ao lado da auditoria, e guarda as 60 últimas
rodadas.

Sobre o paralelismo: o campo **não tem teto** — pedindo 20, ele abre 20. Cada aba é um
navegador inteiro, então o limite prático é a memória da máquina (acima de 12 o painel avisa).
As contas de um lote entram no jogo ao mesmo tempo e pela mesma rede.

O painel lista cada conta com veredito (**Boa** = tem supremo, **Ruim**, **Parcial** quando o
perfil não respondeu, **Sem veredito**, **Falhou**) e as contagens de míticos e supremos de
itens/heróis. Expandir a conta mostra:

- **heróis** supremos/míticos com nome, raridade, Poder, Potencial (barra + faixa) e os itens
  que cada um está usando;
- os **6 atributos** de cada herói — Ataque, Vel. Ataque, Crítico, Defesa, Movimento e Suporte —
  com o valor total, o quanto vem dos itens (`+7`) e o **atributo principal da função** em
  destaque (é o que o jogo marca com a estrela no detalhe do herói); a leitura sai da mesma
  lista que o jogo monta (`ul.agd-stats li[data-tip]`), não de conta própria;
- **itens** supremos e míticos com nome, refino, slot, os atributos que o jogo calcula
  (`+412 Ataque`, `Conjunto …`) e em qual herói está equipado.

Quem estiver rodando aparece marcado com a aba (`aba 3`) — o mapa de aba↔conta fica no
`config.json` e é podado sozinho quando a aba some.

Os dados ficam em `valor-auditoria.json` no userData do app. Importar, puxar das abas ou
receber de uma aba nova **não duplica** conta: a identidade é o `uid` (com o e-mail como
reserva) e a versão mais recente vence, sem apagar heróis já lidos.

Para desligar a injeção: **Configurações → Auditor do Valor Idle**.

### Testes

```bash
npm test              # store + leitura de itens (node) + painel ponta a ponta no Electron
npm run test:store    # fusoes do arquivo de auditoria
npm run test:itens    # leitura da ficha do item no tooltip do jogo
npm run test:painel   # painel inteiro, no Electron
npm run test:itens-painel   # página "Buscar itens", no Electron
npm run preview:painel -- /tmp/painel.png   # gera um PNG do painel com contas de exemplo
```

## Por que é mais leve que um navegador cheio

- Sem extensões, abas extras, sync nem perfil “pessoal”
- Sessão só do jogo, particionada por conta
- Opção de limpar cache/cookies ao iniciar
