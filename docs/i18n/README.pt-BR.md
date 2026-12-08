<div align="center">

<img src="../../assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**Um jogo tático moderno 2.5D com visão superior e uma plataforma de jogos personalizados programável no servidor — construído do zero em TypeScript + Bun com WebGL2 e WebAudio escritos à mão, e zero game engine de terceiros.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](../../LICENSE)

[English](../../README.md) · [简体中文](./README.zh-CN.md) · [Español](./README.es.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Русский](./README.ru.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · **Português (BR)** · [العربية](./README.ar.md) · [فارسی](./README.fa.md)

</div>

![Menu principal do Scrim](../../docs/media/main-menu.png)

<p align="center">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">Baixar no itch.io</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">GitHub Releases</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">Assistir ao teaser de gameplay</a></strong>
</p>

---

## O que é o Scrim

O Scrim combina a clareza tática afiada dos shooters clássicos com visão superior a uma engine própria de renderização 2.5D e áudio espacial, simulação determinística exata bit a bit e uma plataforma completa de jogos personalizados no espírito de CS2D e SourceMod. Jogue solo no **Tutorial** interativo dentro do jogo e nos modos táticos integrados — do desarme competitivo de bomba e furtividade noturna até Battle Royale com 64 combatentes —, hospede partidas diretamente para amigos sem precisar de VPS ou contas, ou crie e publique jogos personalizados totalmente novos com o **Scrim Tools**.

Toda partida — solo, em LAN, hospedada pelo desktop ou em servidor dedicado — roda exatamente na mesma arquitetura de servidor autoritativo.

---

## Engine própria escrita à mão

Sem Unity, Unreal, Godot ou Three.js. Cada subsistema foi escrito do zero em TypeScript:

| Subsistema | Destaques |
| --- | --- |
| **Renderizador 2.5D WebGL2** | Câmera em perspectiva superior com paredes traçadas por *ray-casting* sobre um campo de alturas por ladrilho, regras unificadas de linha de visão e cobertura agachada em 2.5D (em pé você atira por cima de coberturas de 0,95 m; agachado se esconde completamente abaixo delas), luz solar em tempo real e luzes dinâmicas com sombras, clima dinâmico (vento, névoa, chuva, tempestade, neve, nevasca) e ciclos de dia/noite com luar, personagens e materiais procedurais em SDF, *bloom* de seis níveis, *tone mapping* ACES, distorção de onda de choque, granulação de filme e recuperação automática contra perda de contexto WebGL. |
| **Engine espacial WebAudio** | Armas, impactos e ambientes sintetizados em tempo real com espacialização 3D HRTF em *pool* (passos direcionais e pistas acústicas), oclusão por paredes e ecos de parede, atraso por distância e absorção do ar, trilhas dinâmicas de clima/ambiente e um guardião de áudio autorreparador (`src/audio/guard.ts`) que detecta valores não finitos ou filtros descontrolados e reconstrói a cadeia master automaticamente. |
| **Simulação 64 Hz exata bit a bit** | Simulação pura com semente determinística, sem `Math.random`, `Date` ou `performance.now`, impulsionada por `smath` (`src/core/smath.ts`, um port IEEE-754 de `fdlibm`) para que combate e física coincidam bit a bit entre Bun/JavaScriptCore e V8. Escala para mundos de 768 × 768 m com roteamento HPA* 32 × 32 e sustenta gravações `.scrim-replay` compactas, em gzip e navegáveis, além de uma suíte de testes *golden master* exata byte a byte. |
| **Multiplayer sem VPS** | Codec binário sobre canal WebSocket confiável pareado a um canal de datagramas UDP não confiável no desktop (com fallback transparente para WebSocket), predição e reconciliação no cliente, compensação de latência, **redirecionamento de porta UPnP** automático no desktop, **descoberta LAN UDP** sem configuração, **Reconnect & Seat Hold** (`mp.seat_hold_s`), **votação de mapa/modo ao fim da partida** (`sv.map_vote`), console estilo CS, `server.cfg` e `rcon`. |

---

## Plataforma de jogos personalizados e estúdio de criação

O **SDK v1.15.0** do Scrim transforma cada servidor em uma plataforma de jogos programável. Empacote mapas, regras, itens, shaders, VFX, modelos 3D, UI e lógica TypeScript no lado do servidor em pastas autocontidas (`addons/<id>/scrim.json`) que os servidores empacotam automaticamente em downloads `.scrimpack` verificados por SHA-256 para os jogadores que entram.

- **Runtime TypeScript no servidor**: Executa dentro de um sandbox **QuickJS-NG WebAssembly** isolado por script no tick de 64 Hz, com 64 hooks de jogabilidade `before*`/`after*`, API de IA para bots (`bot.*`), persistência SQLite por script, HTTP assíncrono opcional e incorporação exata nos replays.
- **Scrim Surface & SyncTables**: Crie HUDs completos em HTML/CSS/TypeScript (`ui/`) dentro de um iframe transparente em sandbox com passagem de ponteiro, alternância por `Shift+F8`, eventos tipados bidirecionais (`ui.send` / `ui.on`), projeção 3D (`worldToScreen`) e **SyncTables** filtradas por interesse (`tables.set` / `setFor` / `setTeam`).
- **Pipeline de modding 3D em 4 camadas**:
  1. **Atmosfera, câmera e color grading (`graphics.*`)**: Pós-processamento por partida e por jogador, sobrescritas de névoa/sol/luz ambiente e zoom/inclinação/tremor/flash de câmera.
  2. **Post-shaders GLSL personalizados (`shaders/*.frag`)**: Fragment shaders de tela cheia personalizados com validação estática de segurança e opção `video.custom_shaders`.
  3. **VFX, luzes 3D, feixes e decalques personalizados (`data/vfx.json`, `vfx.*`)**: Receitas multicamada de partículas/ondas de choque, além de luzes 3D pontuais/spot, feixes e decalques persistentes.
  4. **Modelos 3D SDF e itens personalizados (`data/models.json`, `data/items.json`, `models.*`)**: Armas, adereços, atores e construções 3D SDF procedurais empacotados dinamicamente no atlas de modelos WebGL2.
- **Scrim Tools & Scrim Hammer (`--tools`)**: Estúdio de criação independente incluído em todo lançamento desktop, trazendo o editor de mapas WebGL2 ao vivo **Scrim Hammer** (simetria/espelho, copiar/colar com multisseleção, iluminação, veículos), editores de **3D Models** e **Custom Items**, construtor `.scrimpack` em um clique e **Test Play** lado a lado.

```ts
import { command, hook, on, say } from "scrim";

hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

- **Vitrine de referência:** [examples/packages/prism-showcase](../../examples/packages/prism-showcase/README.md) — exercita Scrim Surface, SyncTables, todas as 4 camadas de modding 3D, 3 shaders GLSL personalizados, 3 armas 3D SDF personalizadas e comando de esquadrão de bots.
- **Definições do SDK:** [types/scrim.d.ts](../../types/scrim.d.ts) · [types/scrim-ui.d.ts](../../types/scrim-ui.d.ts)
- **Guias:** [64 hooks](../../docs/scripting-hooks.md) · [API de ações, widgets e conteúdo](../../docs/scripting-power-api.md) · [Persistência SQLite](../../docs/scripting-sqlite.md) · [HTTP assíncrono](../../docs/scripting-http.md) · [Objetivos](../../docs/scripting-objectives.md) · [Exemplos](../../examples/)

---

## Segurança e fair play por concepção

Segurança e integridade competitiva fazem parte da arquitetura da engine desde a base, em vez de serem remendadas depois:

- **Anti-wallhack e enquadramento 16:9 justo por construção**: Toda partida roda em um `MatchServer` autoritativo com filtragem rigorosa de névoa de guerra por cliente (`src/sim/field-groups.ts`, `src/sim/interest/`). Inimigos ocultos, estado exclusivo do servidor e mentes de bots são removidos antes da serialização e nunca saem do servidor; o código do cliente lê uma réplica estritamente tipada e somente leitura. Em todas as proporções de monitor (`4:3`, `16:10`, `16:9`, `21:9`, `32:9`), **Settings › Video › Display › Viewport** impõe exatamente as mesmas linhas de visão 16:9 e limites de zoom da partida — suavizando terreno estático escurecido nas bordas extras (**Fog-masked fill**, padrão) ou enquadrando com barras foscas (**Fit 16:9**), mantendo todas as entidades dinâmicas, decalques, luzes, ondas de choque, trilhas na grama e calor térmico selados dentro do 16:9.
- **Clientes apenas de dados e modding em sandbox**: Entrar em um servidor com mods nunca baixa nem executa scripts nativos ou de servidor não confiáveis. Scripts de servidor executam em sandboxes QuickJS-NG WebAssembly com contagem de interrupções e limite de memória. Interfaces personalizadas **Scrim Surface** rodam dentro de um `<iframe>` com CSP estrita (`sandbox="allow-scripts"`, `connect-src 'none'`) com zero acesso à rede ou ao host, e post-shaders GLSL personalizados passam por um validador estático de segurança (sem loops `while`, iterações e amostras de textura limitadas) mais um watchdog de GPU em tempo de execução.
- **Integridade da instalação, atualizações automáticas verificadas e `sv.pure`**: Builds desktop empacotados em Electron ativam endurecimento nativo **FuseV1** (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, `RunAsNode`, `NODE_OPTIONS` e `--inspect` desabilitados), verificam resumos SHA-256 em `resources/integrity.json` na inicialização e suportam **atualizações automáticas pelo GitHub Releases** em um clique (lista restrita de hosts HTTPS, verificação de `SHA256SUMS.txt`, checagem de integridade em área temporária e troca segura com rollback; servidores independentes suportam o mesmo via `scrim-server --check-update` / `--update`). Operadores de servidor podem exigir clientes não modificados já na entrada com `sv.pure` / `sv.pure_hash` (`--pure`, `--pure-hash`).
- **Rede endurecida e zero telemetria**: O canal de datagramas UDP usa tokens de sessão de 48 bits e desafios de validação de rota entre pares; decodificadores binários e o limite `rewindCap` de compensação de latência são estritamente limitados; o `RconGuard` aplica limite de taxa nas tentativas de autenticação; e o Scrim coleta **zero telemetria** — diagnósticos opcionais são exportados estritamente de forma local via **Settings › Game › Export bug report** com ocultação automática de credenciais e tokens.

---

## Início rápido

### Baixar e jogar (Aplicativo desktop — Cliente principal)

Baixe os pacotes pré-compilados para **Windows x64** e **Linux x64** (incluindo **Scrim**, **Scrim Tools** e o **scrim-server** independente) no [itch.io](https://catinrage.itch.io/scrim) ou no [GitHub Releases](https://github.com/catinrage/scrim/releases).

O aplicativo desktop Electron roda em **ANGLE Vulkan** no Windows (compilando shaders em segundos com fallback automático para D3D11 caso o driver falhe), **ANGLE OpenGL** no Linux e **ANGLE Metal** no macOS.

- **Hospedar para amigos:** Abra **Main Menu › Host a game**, escolha qualquer modo ou pacote personalizado e clique em **Host**. A hospedagem desktop tenta **redirecionamento de porta automático via UPnP** e exibe endereços LAN/públicos compartilháveis no menu de pausa (`Esc`). Amigos entram via **Join a server** ou pela lista ao vivo **Local network**.
- **Abrir o Scrim Tools:** Execute `Scrim-Tools.cmd` (Windows), `./Scrim-Tools` (Linux), ou passe `--tools`.

### Compilar e desenvolver a partir do código-fonte

Requer exatamente **[Bun](https://bun.sh/) `1.4.2`** (fixado em `.bun-version` e verificado por `tests/toolchain.test.ts`).

```bash
bun install
bun run dev                  # Servidor local de desenvolvimento no navegador (http://localhost:3000)
bun run desktop:build        # Compilar jogo + servidor + pacote Windows x64 (release/Scrim-win32-x64/)
bun run desktop:install      # Instalar em %USERPROFILE%\Scrim\ com atalhos para Scrim e Scrim Tools
bun run desktop:build:linux  # Compilar pacote Linux x64 (release/Scrim-linux-x64/Scrim)
```

### Servidor dedicado *headless*

```bash
bun run server --port=4477 --mode=tdm --map=harbor --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # Compilar binário independente: release/server/scrim-server(.exe)
```

Redirecione **TCP** (WebSocket) e **UDP** (datagramas desktop) na mesma porta para jogar pela internet. Os binários independentes suportam `scrim-server --version`, `--check-update` e `--update` verificado por SHA-256. Veja [server/README.md](../../server/README.md) para `server.cfg`, `rcon`, `sv.pure` e comandos de console.

---

## Arquitetura e mapa do repositório

```text
scrim/
├── index.ts                  # Ponto de entrada HTTP estático em Bun (desenvolvimento e produção)
├── src/
│   ├── sim/                  # Simulação pura e determinística a 64 Hz (física, LOS 2.5D, modos, bots, interesse)
│   ├── core/                 # smath (fdlibm), fluxos RNG com semente, eventos, manifesto de integridade, build gates
│   ├── render/               # Renderizador WebGL2 escrito à mão, shaders GLSL, iluminação, bloom/ACES, VFX/modelos personalizados
│   ├── audio/                # Engine WebAudio procedural, espacializador HRTF, ecos de parede, guardião autorreparador
│   ├── client/               # Driver de réplica somente leitura, rig IK, visuais, predição & suavização, ponte desktop
│   ├── net/                  # Codec binário, compressão delta, canais WebSocket e datagramas UDP
│   ├── server/               # MatchServer autoritativo, projeção de interesse, assentos, chat, console admin
│   ├── script/               # Sandbox QuickJS-NG WASM, ponte host, SDK convidado, pontes SQLite & HTTP
│   ├── packages/             # Empacotador .scrimpack, verificador SHA-256, validação de Surface UI & ativos personalizados
│   ├── maps/                 # Registro de mapas orientado a dados e construtores procedurais
│   ├── replay/               # Codificador gzip .scrim-replay, validação de cabeçalho e navegação na linha do tempo
│   ├── editor/ & tools-app/  # Editor de mapas WebGL2 ao vivo Scrim Hammer & interface do estúdio Scrim Tools
│   └── ui/                   # Menu principal, configurações, console, HUD, radar, placar, host do iframe Surface
├── server/                   # CLI do servidor dedicado headless, carregador de config, RCON e host UDP
├── desktop/                  # Processo principal Electron, FuseV1, checagem de integridade, auto-updater, UPnP, exportação de bug, empacotador
├── examples/                 # Pacotes de referência (prism-showcase, arena-duel), jogos personalizados & scripts
├── types/                    # Declarações públicas TypeScript do SDK (scrim.d.ts, scrim-ui.d.ts)
├── tools/                    # Bundler de produção, CLI de release, CLI de replay, harness de capturas GPU Playwright
├── tests/                    # Suíte automatizada de testes + gravações golden master exatas byte a byte
└── docs/                     # Contratos de arquitetura, plano da plataforma, checklist de release, guias de scripting
```

- **Contratos e especificações:** [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) · **Plano da plataforma:** [docs/plan/README.md](../../docs/plan/README.md) · **Mapa do código:** [docs/plan/repo-map.md](../../docs/plan/repo-map.md)

---

## Testes e verificação

| Comando | Finalidade |
| --- | --- |
| `bun run check` | Validação completa: verificação de tipos + suíte completa de testes + bundle de produção (`dist/`). |
| `bun run typecheck` | Verificação TypeScript 7 no jogo, em `desktop/` e nos exemplos de jogos personalizados inclusos. |
| `bun run test` | Executa toda a suíte de testes em 8 workers paralelos (~5 s). |
| `bun run test:wire` | Executa os testes de integração do protocolo binário serializado e de rede. |
| `bun run desktop:build:check && bun run desktop:check` | Compila e testa a inicialização do app desktop (verifica composição GPU, shaders e FPS nativo). |
| `bun run desktop:sound` | Executa um minuto roteirizado sem som no app desktop para medir barramentos de áudio e verificar o guardião de áudio. |
| `bun run desktop:net` / `bun run desktop:host` | Verificação ponta a ponta de partidas em rede multi-app e hospedagem/entrada no aplicativo. |
| `bun tools/replay.ts record/check <file>` | Grava ou verifica byte a byte um replay determinístico de partida. |
| `bun tools/shot.ts <scenario> <outDir>` | Captura screenshots de verificação renderizados em GPU via Playwright. |

---

## Contribuições, lançamentos, segurança e licença

- **Contribuições:** Consulte [CONTRIBUTING.md](../../CONTRIBUTING.md) para o fluxo de trabalho, invariantes de engenharia e a concessão de licença de contribuidor.
- **Lançamentos e versionamento:** Consulte [docs/VERSIONING.md](../../docs/VERSIONING.md) para o regulamento de versionamento em 4 segmentos (`MAJOR.MINOR.PATCH.HOTFIX`) e [docs/RELEASE-CHECKLIST.md](../../docs/RELEASE-CHECKLIST.md) para a lista de verificação pré-tag e de publicação.
- **Histórico de alterações:** O histórico de versões é acompanhado em [CHANGELOG.md](../../CHANGELOG.md).
- **Segurança:** Relate vulnerabilidades em privado seguindo [SECURITY.md](../../SECURITY.md).
- **Código de conduta e avisos:** [CODE_OF_CONDUCT.md](../../CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

### Licença

**Código-fonte disponível — Todos os direitos reservados (Source-Available — All Rights Reserved).** Você pode clonar, compilar e executar o Scrim localmente para uso pessoal e não comercial, além de fazer *fork* do repositório para enviar Pull Requests. Redistribuição, uso comercial, hospedagem de derivados comerciais ou mudança de marca exigem autorização prévia por escrito de `catinrage`. Veja [LICENSE](../../LICENSE) para os termos completos.
