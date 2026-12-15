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
| Entrar em todas | Botão azul da toolbar |
| Atualizar todas | Ícone de refresh |
| Limpar cookies/cache | Ícone de lixeira |
| Alternar quantidade (1→2→3→4→6→9) | Ícone de grade |
| Voltar / atualizar / tela cheia / limpar página | Barra de cada conta |
| Painel de auditoria | Botão **Auditoria** da toolbar |

## Painel de auditoria (Valor Idle)

O launcher injeta o **auditor** do Valor Idle nas abas abertas nesse jogo (como faz com o
PIW-QOL) e recebe o resultado no painel — sem Tampermonkey e sem copiar arquivo à mão.

| Onde | O que faz |
|------|-----------|
| **Auditoria** (toolbar) | Abre o painel; a grade de contas fica oculta enquanto ele está aberto |
| **Rodar 4 contas** / **Parar** | Comanda a maratona na aba em foco e mostra o passo atual ao vivo |
| **Importar JSON** | Lê o arquivo exportado pelo auditor (roda antiga ou de outra máquina) |
| **Puxar das abas** | Relê o log salvo nas abas; isso também acontece sozinho ao abrir o painel |
| **Exportar JSON / CSV** | Backup com senhas (JSON) ou planilha sem senhas (CSV, com BOM para o Excel) |

O painel lista cada conta com veredito (**Boa** = tem supremo, **Ruim**, **Parcial** quando o
perfil não respondeu, **Sem veredito**, **Falhou**), míticos e supremos de itens/heróis, e ao
expandir mostra nome, raridade, Poder e Potencial de cada herói supremo ou mítico. **Abrir**
manda a conta para uma aba e preenche o login do jogo.

Os dados ficam em `valor-auditoria.json` no userData do app. Importar, puxar das abas ou
receber de uma aba nova **não duplica** conta: a identidade é o `uid` (com o e-mail como
reserva) e a versão mais recente vence, sem apagar heróis já lidos.

Para desligar a injeção: **Configurações → Auditor do Valor Idle**.

### Testes

```bash
npm test              # store (node) + painel ponta a ponta no Electron
npm run test:painel   # só o painel
npm run preview:painel -- /tmp/painel.png   # gera um PNG do painel com contas de exemplo
```

## Por que é mais leve que um navegador cheio

- Sem extensões, abas extras, sync nem perfil “pessoal”
- Sessão só do jogo, particionada por conta
- Opção de limpar cache/cookies ao iniciar
