<div align="center">

<img src="assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**A modern 2.5D top-down tactical shooter and server-scriptable game platform built from scratch in TypeScript + Bun with hand-written WebGL2 and WebAudio — no third-party game engine.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](LICENSE)

**English** · [简体中文](docs/i18n/README.zh-CN.md) · [Español](docs/i18n/README.es.md) · [日本語](docs/i18n/README.ja.md) · [한국어](docs/i18n/README.ko.md) · [Русский](docs/i18n/README.ru.md) · [Deutsch](docs/i18n/README.de.md) · [Français](docs/i18n/README.fr.md) · [Português (BR)](docs/i18n/README.pt-BR.md) · [العربية](docs/i18n/README.ar.md) · [فارسی](docs/i18n/README.fa.md)

<br />

[![Watch the Scrim Gameplay Teaser on YouTube](https://img.youtube.com/vi/_R-aph8DnRc/maxresdefault.jpg)](https://www.youtube.com/watch?v=_R-aph8DnRc)

**▶ [Watch the Gameplay Teaser on YouTube](https://www.youtube.com/watch?v=_R-aph8DnRc)**

</div>

---

## Why Scrim

Scrim combines the tactical clarity of classic top-down shooters with a custom 2.5D rendering pipeline, spatial audio synthesis, bit-exact deterministic simulation, and a sandboxed server-side scripting SDK. Every match — solo, LAN, or dedicated server — runs through the same authoritative server architecture.

| Pillar | What Scrim Delivers |
| --- | --- |
| **Hand-Written WebGL2 2.5D Engine** | Overhead perspective camera with walls ray-cast through a tile height field, unified 2.5D line-of-sight/cover/crouch rules (standing fires over 0.95 m low cover; crouching takes full cover beneath it), real-time sun and dynamic shadowed lights, dynamic weather (wind, mist, rain, storm, snow, blizzard) and day/night moonlight cycles, procedural SDF characters and materials, six-level bloom, ACES tone mapping, shock distortion, film grain, and automatic WebGL context-loss recovery. |
| **Hand-Written WebAudio Spatial Engine** | Runtime-synthesized weapons, impacts, and environments with pooled HRTF 3D panning (directional footsteps and spatial cues), acoustic wall occlusion and wall-echo taps, distance delay and air absorption, dynamic weather/ambience beds, and a self-healing audio guard (`src/audio/guard.ts`) that detects non-finite or runaway filters and rebuilds the master chain automatically. |
| **Bit-Exact 64 Hz Simulation** | Pure, seeded simulation with zero `Math.random`, `Date`, or `performance.now`, powered by `smath` (`src/core/smath.ts`, an IEEE-754 `fdlibm` port) for bit-identical physics and combat across Bun/JavaScriptCore and V8. Drives compact gzipped `.scrim-replay` recordings with timeline seeking and a byte-exact golden-master test suite. |
| **Authoritative Multiplayer & Ops** | Binary wire protocol over a reliable WebSocket lane paired with a desktop UDP unreliable datagram lane featuring 48-bit session tokens and path-validation challenges (with seamless WebSocket fallback), client-side prediction and reconciliation, lag compensation, strict server-side per-client fog-of-war interest filtering, CS-style server console, `server.cfg`, and `rcon`. |
| **Server-Side TypeScript SDK** | Isolated QuickJS-NG WebAssembly sandbox per script with deterministic interrupt-counted CPU budgets and strict memory caps. Author custom weapons, rules, 64 `before*`/`after*` hooks, HUD widgets, custom actions, bot logic, opt-in async HTTP, and per-script SQLite persistence. Clients receive validated data only — never untrusted code. |

---

## Game Modes & Custom Games

Scrim ships with built-in tactical modes and complete scripted custom games built on the public SDK.

### Built-In Modes

| Mode | ID | Default Map | Summary |
| --- | --- | --- | --- |
| **Tutorial** | `tutorial` | `dust-yard` | Guided 14-lesson solo course covering movement, recoil, grenades, 2.5D cover, sight/sound, and special gear. |
| **Sandbox** | `sandbox` | `dust-valley` | Open-ended combined-arms playground with the full arsenal, vehicles, emplacements, quadcopter drones, buildings, Arcana items, and the `F1` rule/give panel. |
| **Team Deathmatch** | `tdm` | `dust-yard` | Two teams racing to the kill or time limit (default 25 kills / 10 min) with full combined-arms loadouts. |
| **Deathmatch** | `dm` | `dust-yard` | Free-for-all combat with dynamic map-wide spawning away from enemy line of sight (default 15 kills). |
| **Elimination** | `elimination` | `dust-yard` | Round-based, one-life-per-round team combat (Standard first to 8 / Short first to 4) — the base round mode. |
| **Strike** | `strike` | `dust-strike` | 5v5 competitive bomb defusal with round economy, buy zones, buy menu, half-time side swap, and no sandbox tools (`strike-practice` enables tools and free money). |
| **Heist** | `heist` | `depot` | Solo night stealth: one thief armed with a lockpick, smoke, and noise makers infiltrating a nine-guard depot with shuffled safes, light/noise detection, and extraction. |
| **Capture the Flag** | `ctf` | `dust-yard` | 4v4 flag raids (Standard first to 3 / Quick / Long) with carrier tracking, touch returns, and role-aware flag bots. |
| **Nightfall** | `nightfall` | `depot` | Survive from dusk to dawn (7 min) as infected Hollow emerge from the survivors; light slows them, flares sear them, and darkness heals them. |
| **Beacon** | `beacon` | `dust-yard` | Dusk king-of-the-hill over a bright rotating beacon pool that moves every 60 s — hold the light to score while exposing yourself from afar. |
| **Base War** | `basewar` | `old-town` | Top-down commander mode: build spawners and defensive turrets, march up to 200 units per side down three lanes, hold forward pads, break the enemy HQ shield, or possess any friendly unit. |

### Shipped Scripted Custom Games

| Custom Game | ID | Map | Overview |
| --- | --- | --- | --- |
| **Deadwatch** | `deadwatch` | `quarantine` | 1–4 player endless infected survival featuring a 103-offer armory, 76-node talent tree, 24-module upgrade graph, five escort drone classes, and hireable Operatives ([details](examples/deadwatch/README.md)). |
| **Wildcard** | `wildcard` | `wildcard` | 8v8 elimination party circuit dealing 22 distinct mini-games across dedicated stages in *The Circuit* — including Frag Factory, Golden Shot, Rocket Rumble, Arms Race, Kingpin, and Hot Potato ([details](examples/wildcard/README.md)). |
| **Shardfall** | `shardfall` | `meridian` | 5v5 round-based hero shooter with 10 heroes (Duelist, Initiator, Controller, Sentinel), a 3-column item shop, and shard capture objective, plus `shardfall-demo` practice ground ([details](examples/shardfall/README.md)). |
| **Doghouse** | `doghouse` | `doghouse` | 8v8 dedicated-server elimination arena with 96 randomized gear-draw cells, carry-over survivor loadouts, and a Raiders C4 bomb objective ([details](examples/doghouse/README.md)). |

### Shipped Maps

`dust-valley` (192 × 128 m, default) · `dust-yard` (64 × 48 m) · `dust-strike` (90 × 80 m) · `depot` (128 × 48 m) · `old-town` (208 × 120 m) · `quarantine` (82 × 70 m) · `wildcard` (150 × 201 m) · `meridian` (72 × 48 m) · `doghouse` (63 × 57 m)

---

## Quick Start

![Scrim Main Menu](docs/media/main-menu.png)

### Prerequisites

- **[Bun](https://bun.sh/) `1.4.2`** — pinned strictly in `.bun-version` (`tests/toolchain.test.ts` enforces the exact version).

### Browser Development

```bash
bun install
bun run dev
```

Open `http://localhost:3000` (or the port set by `PORT` in `.env`) in any desktop WebGL2 browser. The page opens on the **Main Menu** by default. Pass URL query parameters to launch straight into a configured match:

```text
http://localhost:3000/?mode=strike&map=dust-strike&bots=4v5
http://localhost:3000/?mode=tdm&map=dust-yard&bots=3v3&difficulty=hard&weather=rain&time=22
http://localhost:3000/?menu=0                                  # Skip menu into default sandbox match
http://localhost:3000/?menu=1                                  # Force main menu regardless of other flags
http://localhost:3000/?join=ws://192.168.1.20:4477&name=Ada    # Join a server directly
```

### Desktop App (Primary Client)

The **Electron desktop app** (`desktop/`) is the primary client. It runs on **ANGLE Vulkan** on Windows (compiling shaders in 4–7 s instead of minutes under Chrome D3D11/FXC, with automatic fallback to D3D11 if a driver cannot attach a Vulkan swapchain), **ANGLE OpenGL** on Linux, and **ANGLE Metal** on macOS, presenting at your display's native refresh rate.

```bash
bun run desktop:build             # Build game + server + package Windows x64 (release/Scrim-win32-x64/)
bun run desktop:install           # Install to %USERPROFILE%\Scrim\ with desktop shortcuts (Windows / WSL)
bun run desktop:build:linux       # Package Linux x64 release (release/Scrim-linux-x64/Scrim)
bun run desktop:build:demo        # Package Windows demo build (omits standalone server binary)
bun run desktop:build:demo:linux  # Package Linux demo build
```

> **Tip:** Launch the desktop app with `--dev` to connect it to your live `bun run dev` server on Vulkan, or pass `--query=mode=strike&map=dust-strike` to jump straight into a match.

### Dedicated Server & Hosting

No accounts or external matchmaking servers are required. Players connect directly by address.

- **Host from the desktop app:** Open **Main Menu › Host a game**, select the mode, map, team size, and port (default `4477`), and click **Host**. The pause menu (`Esc`) displays your shareable network address with a one-click Copy button. Friends join via **Main Menu › Join a server**.
- **Run a headless dedicated server:**

```bash
bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
bun run server --config=examples/doghouse/server.json
bun run server:build              # Compile standalone binary: release/server/scrim-server(.exe)
```

Forward **TCP** (WebSocket reliable lane) and **UDP** (desktop datagram lane) on the same port for internet play; if UDP is unavailable, desktop and browser clients fall back cleanly to WebSocket. Servers expose live status JSON at `http://<host>:<port>/status`, support `server.cfg`, `SCRIM_ADMIN_TOKEN`, `rcon`, and automatic gzipped replay recording. See [server/README.md](server/README.md) for the complete server administration reference.

---

## Essential Controls

All bindings are customizable in **Settings › Controls** (keyboard, mouse, and gamepad supported).

| Input | Action |
| --- | --- |
| `W A S D` / Mouse | Move / Aim (camera leads toward the cursor) |
| Left Click / Right Click | Fire or throw grenade / Secondary action (scope, fire selector, suppressor, melee heavy, riot shield stance) |
| `1`–`4`, `6`, `7`, `Q`, Wheel | Primary, sidearm, melee, grenades, deployables (mines, satchel, ammo box, drone), consumables (bandage, medkit), switch |
| `R` / `E` / `G` | Reload / Interact (weapons, doors, MG nests, mortars, vehicles, drone, bomb defuse) / Drop item |
| `C` / `Shift` | Crouch behind low cover (silent, steadier) / Walk silently |
| `F` / `N` / `X` | Flashlight / Night vision or thermal goggles / Gas mask |
| `Z` or Middle Click | Tactical ping & ping wheel (team-visible and answered by bot teammates) |
| `B` / `M` / `Tab` / `P` | Buy menu (Strike, Deadwatch, Shardfall) / Team & Spectate menu / Scoreboard / Radar zoom |
| `F1` / `` ` `` / `Esc` | Sandbox panel / Console / Pause & Settings |

---

## Scripting & Custom Games

Scrim's **SDK v1.15.0** runs server-side TypeScript or JavaScript inside an isolated **QuickJS-NG WebAssembly** runtime. Scripts execute deterministically inside the 64 Hz simulation tick, embed directly into replay files for exact playback, and never ship executable code to clients.

```ts
import { command, hook, on, say } from "scrim";

// Intercept and modify gameplay before it commits
hook("beforeDamage", (ctx) => {
  if (ctx.source === "knife") return { damage: ctx.damage * 2 };
});

// React to completed simulation events
on("death", (e) => {
  if (e.headshot) say(`Headshot elimination by #${e.killerId}!`);
});

// Register chat or operator commands
command("!hello", (who) => {
  if (who) say(`Welcome to the match, ${who.name}.`);
});
```

Run any script on a dedicated server:

```bash
bun run server --mode=dm --map=dust-yard --script=examples/scripts/gun-game.ts
```

- **Full TypeScript definitions:** [types/scrim.d.ts](types/scrim.d.ts)
- **SDK Guides:** [64 Lifecycle & Gameplay Hooks](docs/scripting-hooks.md) · [Actions, Widgets & Content API](docs/scripting-power-api.md) · [Per-Script SQLite Persistence](docs/scripting-sqlite.md) · [Async Server HTTP](docs/scripting-http.md) · [Bomb & Environment Objectives](docs/scripting-objectives.md)
- **Examples:** [examples/](examples/) — includes full modes ([deadwatch](examples/deadwatch/), [wildcard](examples/wildcard/), [shardfall](examples/shardfall/), [doghouse](examples/doghouse/)) and standalone starter scripts ([examples/scripts/](examples/scripts/)).

---

## Architecture & Repository Map

```text
scrim/
├── index.ts                  # Bun dev & production static HTTP entry point
├── src/
│   ├── sim/                  # Pure, deterministic 64 Hz simulation (state, physics, 2.5D LOS, modes, bots, interest)
│   ├── core/                 # smath (fdlibm), seeded RNG streams, event emitter, input, build gates
│   ├── render/               # Hand-written WebGL2 renderer, GLSL shaders, occlusion, lighting, bloom/ACES
│   ├── audio/                # Procedural WebAudio engine, HRTF spatializer, wall echoes, self-healing guard
│   ├── client/               # Read-only replica driver, client systems, IK rig, looks, prediction & smoothing
│   ├── net/                  # Binary wire codec, delta compression, WebSocket & UDP datagram lanes
│   ├── server/               # Authoritative MatchServer, interest projection, seating, chat, admin console
│   ├── script/               # QuickJS-NG WASM sandbox, host bridge, guest SDK library, SQLite & HTTP bridges
│   ├── maps/                 # Data-driven map registry & procedural map builders
│   ├── custom-games/         # Bundled SDK scripts for shipped custom games
│   ├── replay/               # .scrim-replay gzipped tape encoder, header validation & seeking
│   └── ui/                   # Main menu shell, settings, console, HUD, radar, scoreboard, buy menus
├── server/                   # Headless dedicated server CLI, config loader, RCON & UDP host
├── desktop/                  # Electron main process, ANGLE GPU selector/fallback, host bridge, packager
├── examples/                 # Shipped custom game sources & starter scripts
├── types/                    # Generated public scripting SDK declarations (scrim.d.ts)
├── tools/                    # Production bundler, replay CLI, Playwright GPU shot harness, merge gate
├── tests/                    # Full test suite + byte-exact golden-master regression recordings
└── docs/                     # Architecture contracts, platform plan, scripting docs, i18n READMEs
```

- **Contracts & Engine Specs:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Platform Plan & Design Decisions:** [docs/plan/README.md](docs/plan/README.md)
- **Codebase Reference Map:** [docs/plan/repo-map.md](docs/plan/repo-map.md)

---

## Testing & Verification

| Command | Purpose |
| --- | --- |
| `bun run check` | Full green gate: typecheck + full test suite + production bundle (`dist/`). |
| `bun run typecheck` | TypeScript 7 checks across the game, `desktop/`, and shipped custom game examples. |
| `bun run test` | Run the complete test suite across 8 parallel workers (~5 s). |
| `bun run test:wire` | Run full serialized wire-protocol and networking integration tests. |
| `bun run desktop:build:check && bun run desktop:check` | Build and boot-test the desktop app (verifies GPU compositing, shaders, and FPS). |
| `bun run desktop:sound` | Run a muted scripted minute in the desktop app to meter audio buses and verify the audio guard. |
| `bun run desktop:net` / `bun run desktop:host` | End-to-end multi-app networked play and in-app host/join verification. |
| `bun tools/replay.ts record <file> [mode] [map] [bots] [sec]` | Record a headless deterministic match replay. |
| `bun tools/replay.ts check <file>` | Replay a `.json` or `.scrim-replay` file and verify every recorded state hash. |
| `bun tools/shot.ts <scenario> <outDir>` | Capture GPU-rendered verification screenshots via the Playwright shot harness. |

---

## Contributing, Security, Changelog & License

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for workflow guidelines, coding standards, and the contributor license grant required for pull requests.
- **Code of Conduct:** Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- **Security:** Please report vulnerabilities responsibly following [SECURITY.md](SECURITY.md).
- **Changelog:** Release history and notable changes are tracked in [CHANGELOG.md](CHANGELOG.md).
- **Third-Party Notices:** Attributions for bundled dependencies and fonts are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

### License

**Source-Available — All Rights Reserved.** You may clone, build, and run Scrim locally for personal, non-commercial use, and fork the repository to submit pull requests. Redistribution, commercial use, hosting commercial derivatives, or rebranding requires prior written permission from `catinrage`. See [LICENSE](LICENSE) for the complete terms.
