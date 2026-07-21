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

## Por que é mais leve que um navegador cheio

- Sem extensões, abas extras, sync nem perfil “pessoal”
- Sessão só do jogo, particionada por conta
- Opção de limpar cache/cookies ao iniciar
