<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**Um shooter tático moderno 2.5D com visão superior e plataforma de jogos programável no servidor, construído do zero em TypeScript + Bun com WebGL2 e WebAudio escritos à mão — sem nenhuma game engine de terceiros.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · **Português (BR)** · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Menu principal do Scrim](../../docs/media/main-menu.png)

---

## Por que Scrim

O Scrim combina a clareza tática dos shooters clássicos com visão superior a um pipeline de renderização 2.5D próprio, síntese de áudio espacial, simulação determinística exata bit a bit e um SDK de scripts isolado no servidor. Toda partida — solo, em LAN ou em servidor dedicado — roda sobre a mesma arquitetura de servidor autoritativo.

| Pilar | O que o Scrim entrega |
| --- | --- |
| **Engine 2.5D WebGL2 escrita à mão** | Câmera em perspectiva superior com paredes traçadas por *ray-casting* sobre um campo de alturas por ladrilho, regras unificadas de linha de visão, cobertura e agachamento em 2.5D (em pé você atira por cima de muretas de 0,95 m; agachado fica totalmente protegido atrás delas), luz solar em tempo real e luzes dinâmicas com sombras, clima dinâmico (vento, névoa, chuva, tempestade, neve, nevasca) e ciclos de dia/noite com luar, personagens e materiais procedurais em SDF, *bloom* de seis níveis, *tone mapping* ACES, distorção de onda de choque, granulação de filme e recuperação automática contra perda de contexto WebGL. |
| **Engine espacial WebAudio escrita à mão** | Armas, impactos e ambientes sintetizados em tempo real com espacialização 3D HRTF em *pool* (passos direcionais e pistas sonoras), oclusão acústica e ecos de parede, atraso por distância e absorção do ar, trilhas dinâmicas de clima/ambiente e um guardião de áudio autorreparador (`src/audio/guard.ts`) que detecta valores não finitos ou filtros descontrolados e reconstrói a cadeia master automaticamente. |
| **Simulação exata bit a bit a 64 Hz** | Simulação pura com semente determinística, sem `Math.random`, `Date` ou `performance.now`, apoiada por `smath` (`src/core/smath.ts`, um port IEEE-754 de `fdlibm`) garantindo física e combate idênticos bit a bit entre Bun/JavaScriptCore e V8. Sustenta gravações compactas `.scrim-replay` em gzip com navegação na linha do tempo e uma suíte de regressão *golden master* exata byte a byte. |
| **Multiplayer autoritativo e operação** | Protocolo binário sobre canal WebSocket confiável aliado a um canal de datagramas UDP não confiável no desktop, com tokens de sessão de 48 bits e desafios de validação de rota (com fallback transparente para WebSocket), predição e reconciliação no cliente, compensação de latência, filtragem rigorosa de névoa de guerra por cliente no servidor, console estilo CS, `server.cfg` e `rcon`. |
| **SDK TypeScript no lado do servidor** | Sandbox WebAssembly QuickJS-NG isolado por script, com orçamento determinístico de CPU contado por interrupções e limites rígidos de memória. Crie armas personalizadas, regras, 64 hooks `before*`/`after*`, widgets de HUD, ações customizadas, lógica de bots, HTTP assíncrono opcional e persistência SQLite por script. Clientes recebem apenas dados validados — nunca código não confiável. |

---

## Modos de jogo e jogos personalizados

O Scrim inclui modos táticos nativos além de jogos personalizados completos feitos com o SDK público.

### Modos integrados

| Modo | ID | Mapa padrão | Resumo |
| --- | --- | --- | --- |
| **Tutorial** | `tutorial` | `dust-yard` | Curso guiado solo de 14 lições cobrindo movimentação, recuo, granadas, cobertura 2.5D, visão/som e equipamentos especiais. |
| **Sandbox** | `sandbox` | `dust-valley` | Campo aberto de armas combinadas com todo o arsenal, veículos, metralhadoras e morteiros fixos, drones quadricópteros, construções, itens Arcana e o painel `F1` de regras e equipamentos. |
| **Team Deathmatch** | `tdm` | `dust-yard` | Duas equipes disputando até o limite de abates ou tempo (padrão: 25 abates / 10 min) com arsenal completo. |
| **Deathmatch** | `dm` | `dust-yard` | Todos contra todos com renascimento dinâmico pelo mapa inteiro longe da linha de visão inimiga (padrão: 15 abates). |
| **Elimination** | `elimination` | `dust-yard` | Combate em equipe por rodadas com uma vida por rodada (Padrão até 8 / Curto até 4) — a base dos modos por rodada. |
| **Strike** | `strike` | `dust-strike` | Desarme competitivo de bomba 5v5 com economia por rodada, zonas e menu de compra, troca de lados no intervalo e sem ferramentas de sandbox (`strike-practice` libera ferramentas e dinheiro infinito). |
| **Heist** | `heist` | `depot` | Furtividade noturna solo: um ladrão munido de gazua, fumaça e iscas sonoras invade um depósito patrulhado por nove guardas, com cofres aleatórios, detecção por luz/ruído e extração. |
| **Capture the Flag** | `ctf` | `dust-yard` | Captura de bandeira 4v4 (Padrão até 3 / Rápido / Longo) com rastreamento do portador, devolução por toque e bots com papéis táticos. |
| **Nightfall** | `nightfall` | `depot` | Sobreviva do anoitecer ao amanhecer (7 min) enquanto infectados Hollow surgem entre os sobreviventes: a luz os desacelera, sinalizadores os queimam e a escuridão os cura. |
| **Beacon** | `beacon` | `dust-yard` | Rei da colina ao entardecer sobre um intenso feixe de luz que muda de lugar a cada 60 s — segure a luz para pontuar enquanto fica exposto à distância. |
| **Base War** | `basewar` | `old-town` | Modo comandante de cima para baixo: construa geradores e torres defensivas, envie até 200 unidades por lado em três rotas, domine plataformas avançadas, quebre o escudo do QG inimigo ou assuma o controle direto de qualquer unidade aliada. |

### Jogos personalizados scriptados inclusos

| Jogo personalizado | ID | Mapa | Visão geral |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | Sobrevivência infinita contra ondas de infectados para 1–4 jogadores com arsenal de 103 ofertas, árvore de 76 talentos, grafo de 24 melhorias, cinco classes de drones de escolta e Operativos contratáveis ([detalhes](../../examples/deadwatch/README.md)). |
| **Wildcard** | `wildcard` | `wildcard` | Circuito festivo de eliminação 8v8 que sorteia 22 minijogos distintos em arenas dedicadas em *The Circuit* — incluindo Frag Factory, Golden Shot, Rocket Rumble, Arms Race, Kingpin e Hot Potato ([detalhes](../../examples/wildcard/README.md)). |
| **Shardfall** | `shardfall` | `meridian` | Hero shooter 5v5 por rodadas com 10 heróis (Duelist, Initiator, Controller, Sentinel), loja de itens em 3 colunas e captura do fragmento, além do campo de treino `shardfall-demo` ([detalhes](../../examples/shardfall/README.md)). |
| **Doghouse** | `doghouse` | `doghouse` | Arena de eliminação 8v8 para servidor dedicado com 96 células de sorteio aleatório de equipamento, manutenção de equipamento ao sobreviver e objetivo de bomba C4 para Raiders ([detalhes](../../examples/doghouse/README.md)). |

### Mapas inclusos

`dust-valley` (192 × 128 m, padrão) · `dust-yard` (64 × 48 m) · `dust-strike` (90 × 80 m) · `depot` (128 × 48 m) · `old-town` (208 × 120 m) · `quarantine` (82 × 70 m) · `wildcard` (150 × 201 m) · `meridian` (72 × 48 m) · `doghouse` (63 × 57 m)

---

## Início rápido

### Pré-requisitos

- **[Bun](https://bun.sh/) `1.4.2`** — fixado estritamente em `.bun-version` (`tests/toolchain.test.ts` exige a versão exata).

### Desenvolvimento no navegador

```bash
bun install
bun run dev
```

Abra `http://localhost:3000` (ou a porta definida por `PORT` no `.env`) em qualquer navegador desktop com WebGL2. A página abre no **Menu principal** por padrão. Use parâmetros na URL para entrar direto em uma partida configurada:

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # Pular o menu direto para o sandbox padrão
http://localhost:3000/?menu=1                                  # Forçar o menu principal independentemente das opções
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # Entrar diretamente em um servidor
```

### Aplicativo desktop (cliente principal)

O **aplicativo desktop em Electron** (`desktop/`) é o cliente principal. Ele roda em **ANGLE Vulkan** no Windows (compilando shaders em 4–7 s em vez de minutos no Chrome D3D11/FXC, com fallback automático para D3D11 caso o driver não suporte *swapchain* Vulkan), **ANGLE OpenGL** no Linux e **ANGLE Metal** no macOS, renderizando na taxa de atualização nativa do monitor.

```bash
bun run desktop:build             # Compilar jogo + servidor e empacotar Windows x64 (release/Scrim-win32-x64/)
bun run desktop:install           # Instalar em %USERPROFILE%\Scrim\ com atalhos na área de trabalho (Windows / WSL)
bun run desktop:build:linux       # Empacotar release Linux x64 (release/Scrim-linux-x64/Scrim)
bun run desktop:build:demo        # Empacotar build demo Windows (sem binário de servidor independente)
bun run desktop:build:demo:linux  # Empacotar build demo Linux
```

> **Dica:** Inicie o app desktop com `--dev` para conectá-lo ao seu servidor local `bun run dev` usando Vulkan, ou passe `--query=mode=strike&map=dust-strike` para cair direto na partida.

### Servidor dedicado e hospedagem

Sem contas nem servidores externos de matchmaking — jogadores se conectam diretamente pelo endereço.

- **Hospedar pelo app desktop:** Abra **Main Menu › Host a game**, escolha modo, mapa, tamanho dos times e porta (padrão `4477`) e clique em **Host**. O menu de pausa (`Esc`) exibe seu endereço compartilhável com botão de copiar em um clique; amigos entram por **Main Menu › Join a server**.
- **Rodar um servidor dedicado *headless*:**

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # Compilar binário independente: release/server/scrim-server(.exe)
```

Redirecione **TCP** (canal WebSocket confiável) e **UDP** (canal de datagramas do desktop) na mesma porta para jogar pela internet; se o UDP estiver bloqueado, clientes desktop e navegador continuam sem interrupção via WebSocket. O servidor expõe status JSON ao vivo em `http://<host>:<port>/status` e suporta `server.cfg`, `SCRIM_ADMIN_TOKEN`, `rcon` e gravação automática de replays em gzip. Veja a referência completa em [server/README.md](../../server/README.md).

---

## Controles essenciais

Todas as teclas podem ser remapeadas em **Settings › Controls** (suporte a teclado, mouse e controle).

| Entrada | Ação |
| --- | --- |
| `W A S D` / Mouse | Mover / Mirar (a câmera acompanha a direção do cursor) |
| Clique esquerdo / Clique direito | Atirar ou arremessar granada / Ação secundária (mira, seletor de disparo, silenciador, golpe pesado, postura do escudo tático) |
| `1`–`4`, `6`, `7`, `Q`, Roda | Arma primária, pistola, corpo a corpo, granadas, implantáveis (minas, carga explosiva, caixa de munição, drone), consumíveis (bandagem, kit médico), trocar arma |
| `R` / `E` / `G` | Recarregar / Interagir (armas, portas, ninhos de metralhadora, morteiros, veículos, drone, desarmar bomba) / Largar item |
| `C` / `Shift` | Agachar atrás de cobertura baixa (silencioso, mira mais estável) / Andar em silêncio |
| `F` / `N` / `X` | Lanterna / Visão noturna ou óculos térmicos / Máscara de gás |
| `Z` ou Clique do meio | Ping tático e roda de pings (visível ao time e atendido por bots aliados) |
| `B` / `M` / `Tab` / `P` | Menu de compras (Strike, Deadwatch, Shardfall) / Menu de time e espectador / Placar / Zoom do radar |
| `F1` / `` ` `` / `Esc` | Painel sandbox / Console / Pausa e configurações |

---

## Scripting e jogos personalizados

O **SDK v1.15.0** do Scrim executa TypeScript ou JavaScript no servidor dentro de um runtime isolado **QuickJS-NG WebAssembly**. Scripts rodam de forma determinística no tick de simulação de 64 Hz, são embutidos nos arquivos de replay para reprodução fiel e nunca enviam código executável para os clientes.

```ts
import { command, hook, on, say } from "scrim";

// Intercepte e modifique a jogabilidade antes de confirmar o dano
hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

// Reaja a eventos concluídos da simulação
on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

// Registre comandos de chat ou de console do operador
command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

Execute qualquer script em um servidor dedicado:

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

- **Declarações TypeScript completas:** [types/scrim.d.ts](../../types/scrim.d.ts)
- **Guias do SDK:** [64 hooks de ciclo de vida e jogabilidade](../../docs/scripting-hooks.md) · [API de ações, widgets e variantes de conteúdo](../../docs/scripting-power-api.md) · [Persistência SQLite por script](../../docs/scripting-sqlite.md) · [HTTP assíncrono no servidor](../../docs/scripting-http.md) · [Objetivos de bomba e ambiente](../../docs/scripting-objectives.md)
- **Exemplos:** [examples/](../../examples/) — inclui modos completos ([deadwatch](../../examples/deadwatch/), [wildcard](../../examples/wildcard/), [shardfall](../../examples/shardfall/), [doghouse](../../examples/doghouse/)) e scripts iniciais independentes ([examples/scripts/](../../examples/scripts/)).

---

## Arquitetura e mapa do repositório

```text
scrim/
├── index.ts                  # Ponto de entrada HTTP em Bun (desenvolvimento e produção)
├── src/
│   ├── sim/                  # Simulação pura e determinística a 64 Hz (estado, física, LOS 2.5D, modos, bots, interesse)
│   ├── core/                 # smath (fdlibm), fluxos RNG com semente, emissor de eventos, entrada e gates de build
│   ├── render/               # Renderizador WebGL2 feito à mão, shaders GLSL, oclusão, iluminação e bloom/ACES
│   ├── audio/                # Engine WebAudio procedural, espacializador HRTF, ecos de parede e guardião autorreparador
│   ├── client/               # Driver de réplica somente leitura, sistemas cliente, rig IK, visuais, predição
│   ├── net/                  # Codec binário, compressão delta, canais WebSocket e datagramas UDP
│   ├── server/               # MatchServer autoritativo, projeção de interesse, assentos, chat e console admin
│   ├── script/               # Sandbox QuickJS-NG WASM, ponte host, SDK convidado, pontes SQLite e HTTP
│   ├── maps/                 # Registro de mapas orientado a dados e construtores procedurais de mapas
│   ├── custom-games/         # Scripts SDK empacotados dos jogos personalizados inclusos
│   ├── replay/               # Codificador gzip .scrim-replay, validação de cabeçalho e navegação na linha do tempo
│   └── ui/                   # Menu principal, configurações, console, HUD, radar, placar e menus de compra
├── server/                   # CLI do servidor dedicado headless, carregador de config, RCON e host UDP
├── desktop/                  # Processo principal Electron, seletor/fallback ANGLE GPU, ponte host e empacotador
├── examples/                 # Código-fonte dos jogos personalizados inclusos e scripts de exemplo
├── types/                    # Declarações públicas geradas do SDK de scripting (scrim.d.ts)
├── tools/                    # Bundler de produção, CLI de replay, harness de capturas GPU Playwright, merge gate
├── tests/                    # Suíte completa de testes + gravações golden master exatas byte a byte
└── docs/                     # Contratos de arquitetura, plano da plataforma, docs de scripting e READMEs i18n
```

- **Contratos e especificações da engine:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)
- **Plano da plataforma e decisões de design:** [docs/plan/README.md](../../docs/plan/README.md)
- **Mapa de referência do código:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## Testes e verificação

| Comando | Finalidade |
| --- | --- |
| `bun run check` | Validação completa: verificação de tipos + suíte inteira de testes + bundle de produção (`dist/`). |
| `bun run typecheck` | Verificação TypeScript 7 para o jogo, `desktop/` e exemplos de jogos personalizados. |
| `bun run test` | Executa toda a suíte de testes em 8 workers paralelos (~5 s). |
| `bun run test:wire` | Executa os testes completos de integração de protocolo binário e rede serializada. |
| `bun run desktop:build:check && bun run desktop:check` | Compila e verifica a inicialização do app desktop (composição GPU, shaders e FPS). |
| `bun run desktop:sound` | Executa um minuto roteirizado sem som no app desktop para medir barramentos de áudio e validar o guardião. |
| `bun run desktop:net` / `bun run desktop:host` | Testes ponta a ponta de partidas em rede multi-app e hospedagem/entrada pelo menu. |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | Grava um replay determinístico de partida em modo *headless*. |
| `bun tools/replay.ts check <file>` | Reproduz um arquivo `.json` ou `.scrim-replay` e valida todos os hashes de estado gravados. |
| `bun tools/shot.ts <scenario> <outDir>` | Captura screenshots de verificação renderizados em GPU via Playwright. |

---

## Contribuições, segurança, histórico de versões e licença

- **Contribuições:** Consulte [CONTRIBUTING.md](../../CONTRIBUTING.md) para ver o fluxo de trabalho, padrões de código e a concessão de licença de contribuidor exigida para Pull Requests.
- **Código de conduta:** A participação segue [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md).
- **Segurança:** Relate vulnerabilidades de forma responsável seguindo [SECURITY.md](../../SECURITY.md).
- **Histórico de versões:** Lançamentos e mudanças relevantes são registrados em [CHANGELOG.md](../../CHANGELOG.md).
- **Avisos de terceiros:** Atribuições de dependências e fontes incluídas estão em [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).

### Licença

**Código-fonte disponível — Todos os direitos reservados (Source-Available — All Rights Reserved).** Você pode clonar, compilar e executar o Scrim localmente para uso pessoal e não comercial, além de fazer *fork* do repositório para enviar Pull Requests. Redistribuição, uso comercial, hospedagem de derivados comerciais ou mudança de marca exigem autorização prévia por escrito de `catinrage`. Veja todos os termos em [LICENSE](../../LICENSE).
