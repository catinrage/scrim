<div align="center">

<img src="assets/branding/scrim-logo.png" alt="Scrim" width="280" />

# Scrim

**A modern 2.5D top-down tactical game and server-scriptable custom-game platform — built from scratch in TypeScript + Bun with hand-written WebGL2 and WebAudio, and zero third-party game engine.**

[![CI](https://github.com/catinrage/scrim/actions/workflows/ci.yml/badge.svg)](https://github.com/catinrage/scrim/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/catinrage/scrim?include_prereleases)](https://github.com/catinrage/scrim/releases)
[![SDK Docs](https://img.shields.io/badge/SDK%20Docs-v1.19-ffb35c?logo=vitepress&logoColor=14151a)](https://catinrage.github.io/scrim/)
[![Discord](https://img.shields.io/discord/1580501137671458939?label=Discord&logo=discord&logoColor=white&color=5865F2)](https://discord.gg/vnHCYHsHek)
[![Download on itch.io](https://img.shields.io/badge/itch.io-Download-fa5c5c?logo=itchdotio&logoColor=white)](https://catinrage.itch.io/scrim)
[![Watch Teaser](https://img.shields.io/badge/YouTube-Watch%20Teaser-ff0000?logo=youtube&logoColor=white)](https://www.youtube.com/watch?v=_R-aph8DnRc)
![Bun 1.4.2](https://img.shields.io/badge/Bun-1.4.2-fbf0df?logo=bun&logoColor=14151a)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![WebGL2 + WebAudio](https://img.shields.io/badge/Engine-WebGL2%20%2B%20WebAudio-e0a43b)
[![License: Source-Available](https://img.shields.io/badge/License-Source--Available%20%E2%80%94%20All%20Rights%20Reserved-b32d2e)](LICENSE)

**English** · [简体中文](docs/i18n/README.zh-CN.md) · [Español](docs/i18n/README.es.md) · [日本語](docs/i18n/README.ja.md) · [한국어](docs/i18n/README.ko.md) · [Русский](docs/i18n/README.ru.md) · [Deutsch](docs/i18n/README.de.md) · [Français](docs/i18n/README.fr.md) · [Português (BR)](docs/i18n/README.pt-BR.md) · [العربية](docs/i18n/README.ar.md) · [فارسی](docs/i18n/README.fa.md)

</div>

![Scrim Main Menu](docs/media/main-menu.png)

<p align="center">
  <strong>⬇ <a href="https://catinrage.itch.io/scrim">Download on itch.io</a></strong>
  &nbsp;·&nbsp;
  <strong>📦 <a href="https://github.com/catinrage/scrim/releases">GitHub Releases</a></strong>
  &nbsp;·&nbsp;
  <strong>📘 <a href="https://catinrage.github.io/scrim/">Scrim SDK Docs</a></strong>
  &nbsp;·&nbsp;
  <strong>💬 <a href="https://discord.gg/vnHCYHsHek">Join Discord</a></strong>
  &nbsp;·&nbsp;
  <strong>▶ <a href="https://www.youtube.com/watch?v=_R-aph8DnRc">Watch the Gameplay Teaser</a></strong>
</p>

---

## What Scrim Is

Scrim pairs the razor-sharp tactical clarity of classic top-down shooters with a custom 2.5D rendering and spatial audio engine, bit-exact deterministic simulation, and a **script-first custom-game platform** in the spirit of CS2D and SourceMod. All **11 shipped first-party modes** — from competitive bomb defusal (`Strike`), night stealth (`Heist`), and zombie survival (`Nightfall`) to Capture the Flag, Base War, and 64-combatant Battle Royale — are built as pure scripted packages under [`games/`](games/) on the exact same public **Scrim SDK (`scrim` + `scrim/std`)** and sandboxed **Scrim Surface** HUD that community creators use.

Every match — solo, LAN, desktop-hosted, or dedicated server — runs through the exact same authoritative server architecture.

---

## Hand-Written Custom Engine

No Unity, Unreal, Godot, or Three.js. Every subsystem is written from scratch in TypeScript:

| Subsystem | Highlights |
| --- | --- |
| **WebGL2 2.5D Renderer** | Overhead perspective camera with walls ray-cast through a tile height field, unified 2.5D line-of-sight and crouch-cover rules (standing fires over 0.95 m cover; crouching hides completely beneath it), real-time sun and dynamic shadowed lights, **3D articulated FLIR thermal goggles** (full bodies, muzzle flash cones, hot projectiles, machinery, drones, and lit lamps), **Shared Ally Vision** (`rules.shared_vision`), dynamic weather (wind, mist, rain, storm, snow, blizzard) and day/night moonlight cycles, procedural SDF characters and materials, six-level bloom, ACES tone mapping, shock distortion, film grain, and automatic WebGL context-loss recovery. |
| **Spatial WebAudio Engine** | Runtime-synthesized weapons, impacts, and environments with pooled HRTF 3D panning (directional footsteps and acoustic cues), wall occlusion and wall-echo taps, distance delay and air absorption, dynamic weather/ambience beds, and a self-healing audio guard (`src/audio/guard.ts`) that detects non-finite or runaway filters and rebuilds the master chain automatically. |
| **Bit-Exact 64 Hz Simulation** | Pure, seeded simulation with zero `Math.random`, `Date`, or `performance.now`, powered by `smath` (`src/core/smath.ts`, an IEEE-754 `fdlibm` port) so combat and physics match bit-for-bit across Bun/JavaScriptCore and V8. Includes surface-mounted satchels, automatic reload on empty magazines, authentic Strike (`de_`) bomb rules, 768 × 768 m worlds with 32 × 32 HPA* routing, compact gzipped `.scrim-replay` recordings, and a byte-exact golden-master test suite. |
| **Zero-VPS Multiplayer** | Binary wire codec over a reliable WebSocket lane paired with a desktop UDP unreliable datagram lane (with seamless WebSocket fallback), client-side prediction and reconciliation, lag compensation, automatic desktop **UPnP port-forwarding**, multi-NIC-deduplicated **UDP LAN discovery**, **Reconnect & Seat Hold** (`mp.seat_hold_s`), **End-of-Match Map/Mode Vote** (`sv.map_vote`), persistent server ban lists (`bans.json`), CS-style console, `server.cfg`, and `rcon`. |

---

## v0.5.0 Platform Architecture & Scrim SDK (`v1.19.0`)

Scrim is a script-first multiplayer game platform: the engine ships a blank `"scripted"` runtime, and **every first-party game ([`games/`](games/)) is built on the exact same public `"scrim"` + `"scrim/std"` SDK and sandboxed Scrim Surface HUD** available to community creators. Package maps, rules, items, shaders, VFX, 3D models, UI, and server-side TypeScript logic into self-contained folders (`games/<id>/scrim.json` or `addons/<id>/scrim.json`) that servers automatically bundle into SHA-256-verified `.scrimpack` downloads for joining players.

- **11/11 First-Party Scripted Games ([`games/`](games/README.md))**: `tdm`, `dm`, `elimination`, `sandbox`, `ctf`, `beacon`, `nightfall`, `strike`, `battle-royale`, `heist`, and `basewar` all run on `"scrim"` + `"scrim/std"` and launch via Main Menu, `?game=<id>`, or `scrim-server --game=<id>`.
- **Server-Side TypeScript Runtime (`scrim` v1.19 & `scrim/std`)**: Runs inside an isolated **QuickJS-NG WebAssembly** sandbox per script on the 64 Hz tick with **64 `before*`/`after*` hooks**, generic scriptable 3D entities (`world.spawnEntity`, carrier attachment, `E` interaction channels, custom 3D SDF models), player control modes (`"soldier"`, `"cursor"`, `"raw"`, `cursorClick`), 2D/2.5D camera overrides (`lockX`, `lockY`, `followEntity`, `lookAhead`), map-authored placement discovery (`world.map().placements`), Bot AI (`bot.*`), per-script SQLite persistence, opt-in async HTTP, exact replay embedding, and reusable `scrim/std` game kits (`runScoreMatch`, `runRoundMatch`, `runEconomy`, `runStormZone`, `runWaveSurvival`, `useSandboxLoadout`, `useDmSpawns`).
- **100% Scrim Surface Standard HUD (`std/hud`) & SyncTables**: Even Scrim's default tactical HUD — circular compass bezel radar with architectural floorplan & visibility cones, mode bar with alive pips, SVG weapon silhouettes, animated sliding tile bar, vitals, killfeed, scoreboard, and Armory Buy Menu — runs inside the hardened `<iframe sandbox="allow-scripts">` via `window.ScrimUI` only. Fork it, selectively hide sections (`match.setHud("default", { hide: [...] })`), or ship a completely custom HTML/CSS/TypeScript UI (`"replace"` / `"none"`) with pointer pass-through, `Shift+F8` toggle, typed events (`ui.send` / `ui.on`), 3D projection (`worldToScreen`), and interest-scoped **SyncTables** (`tables.set` / `setFor` / `setTeam`).
- **4-Tier 3D Modding Pipeline**:
  1. **Atmosphere, Camera & Color Grading (`graphics.*`)**: Per-match and per-player post-processing, fog/sun/ambient overrides, and camera zoom/roll/shake/flash.
  2. **Custom GLSL Post Shaders (`shaders/*.frag`)**: Full-screen custom fragment shaders with static safety validation and a `video.custom_shaders` toggle.
  3. **Custom VFX, 3D Lights, Beams & Decals (`data/vfx.json`, `vfx.*`)**: Multi-layer particle/shockwave recipes plus persistent 3D point/spot lights, beams, and decals.
  4. **Custom 3D SDF Models & Items (`data/models.json`, `data/items.json`, `models.*`)**: Procedural 3D SDF weapons, props, actors, and buildings packed dynamically into the WebGL2 model atlas.
- **Scrim Tools & Scrim Hammer (`--tools`)**: Standalone creator studio shipped with every desktop release featuring the live WebGL2 **Scrim Hammer** map editor (symmetry/mirror, multi-select copy/paste, lighting, vehicles), **3D Models** & **Custom Items** editors, one-click `.scrimpack` builder, and side-by-side **Test Play**.

```ts
import { command, hook, match, on, say } from "scrim";
import { runScoreMatch, useSandboxLoadout } from "scrim/std";

match.setHud("default");
useSandboxLoadout();
runScoreMatch({ title: "KNIFE ARENA", scoreLimit: 25, timeLimitSeconds: 600 });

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

### Official Scrim SDK Documentation (`https://catinrage.github.io/scrim/`)

Full searchable guides, worked examples, and complete API references for every function, event, hook, and `window.ScrimUI` method live on the official VitePress documentation site:

| Section | Pages |
| --- | --- |
| **Start & Guides** | [Home](https://catinrage.github.io/scrim/) · [Getting Started](https://catinrage.github.io/scrim/guide/getting-started) · [Architecture](https://catinrage.github.io/scrim/guide/architecture) · [Packages & `.scrimpack`](https://catinrage.github.io/scrim/guide/packages) · [Standard Library (`scrim/std`)](https://catinrage.github.io/scrim/guide/stdlib) · [Scrim Surface UI](https://catinrage.github.io/scrim/guide/surface-ui) · [3D Entities](https://catinrage.github.io/scrim/guide/entities) · [Controls & Camera](https://catinrage.github.io/scrim/guide/controls-and-camera) · [Graphics, Shaders & VFX](https://catinrage.github.io/scrim/guide/graphics-and-shaders) |
| **API Reference** | [Core SDK (`scrim` v1.19)](https://catinrage.github.io/scrim/reference/scrim-sdk) · [Standard Library (`scrim/std`)](https://catinrage.github.io/scrim/reference/scrim-std) · [Events & 64 Hooks](https://catinrage.github.io/scrim/reference/events-and-hooks) · [Players & Bots](https://catinrage.github.io/scrim/reference/players-and-bots) · [World & Entities](https://catinrage.github.io/scrim/reference/world-and-entities) · [Match & Content](https://catinrage.github.io/scrim/reference/match-and-content) · [Graphics, VFX & Audio](https://catinrage.github.io/scrim/reference/graphics-vfx-audio) · [Networking, SQLite & HTTP](https://catinrage.github.io/scrim/reference/networking-and-storage) · [Surface UI (`window.ScrimUI`)](https://catinrage.github.io/scrim/reference/surface-api) · [Manifest (`scrim.json`)](https://catinrage.github.io/scrim/reference/manifest) |
| **Examples & Source** | [TDM / DM / Elimination](https://catinrage.github.io/scrim/examples/tdm-dm-elimination) · [Capture the Flag](https://catinrage.github.io/scrim/examples/capture-the-flag) · [Cursor RTS](https://catinrage.github.io/scrim/examples/cursor-rts) · [Prism Showcase](https://catinrage.github.io/scrim/examples/prism-showcase) · [First-Party Games (`games/`)](games/README.md) · [Type Declarations (`types/`)](types/scrim.d.ts) |

---

## Security & Fair Play by Design

Security and competitive integrity are built into the engine architecture rather than bolted on afterward:

- **Anti-Wallhack & Fair 16:9 Framing by Construction**: Every match runs on an authoritative `MatchServer` with strict per-client Fog-of-War interest filtering (`src/sim/field-groups.ts`, `src/sim/interest/`). Hidden enemies, server-only state, and bot minds are stripped before serialization and never leave the server; client code reads a strictly typed, read-only replica. Across all monitor aspect ratios (`4:3`, `16:10`, `16:9`, `21:9`, `32:9`), **Settings › Video › Display › Viewport** enforces the exact same 16:9 combat sightlines and match zoom caps — smoothly feathering darkened static terrain into extra edges (**Fog-masked fill**, default) or framing with matte bars (**Fit 16:9**) while sealing all dynamic entities, decals, lights, shockwaves, grass trails, and thermal heat inside 16:9.
- **Data-Only Clients & Sandboxed Modding**: Joining a modded server never downloads or executes untrusted native or server scripts. Server scripts execute inside interrupt-counted, memory-capped QuickJS-NG WebAssembly sandboxes. Custom **Scrim Surface** UIs run inside a strict-CSP `<iframe>` (`sandbox="allow-scripts"`, `connect-src 'none'`) with zero network or host access, and custom GLSL post shaders pass a static safety validator (no `while` loops, bounded iterations and texture taps) plus a runtime GPU watchdog.
- **Client Install Integrity, Verified Auto-Updates & `sv.pure`**: Packaged Electron desktop builds enable native **FuseV1 hardening** (`EnableEmbeddedAsarIntegrityValidation`, `OnlyLoadAppFromAsar`, disabled `RunAsNode`, `NODE_OPTIONS`, and `--inspect`), verify SHA-256 digests in `resources/integrity.json` on startup, and support one-click **GitHub Releases auto-updates** (strict HTTPS host allowlist, `SHA256SUMS.txt` verification, staged integrity check, and rollback-safe swap; standalone servers support the same via `scrim-server --check-update` / `--update`). Server operators can enforce unmodified clients at the door with `sv.pure` / `sv.pure_hash` (`--pure`, `--pure-hash`).
- **Hardened Networking & Zero Telemetry**: The UDP datagram lane uses 48-bit session tokens and peer path-validation challenges; binary wire unpackers and lag-compensation `rewindCap` are strictly bounded; `RconGuard` rate-limits authentication attempts; and Scrim collects **zero telemetry** — optional diagnostics are exported strictly locally via **Settings › Game › Export bug report** with automatic credential/token redaction.

---

## Quick Start

### Download & Play (Desktop App — Primary Client)

Download prebuilt **Windows x64** and **Linux x64** packages (including **Scrim**, **Scrim Tools**, and the standalone **scrim-server**) from [itch.io](https://catinrage.itch.io/scrim) or [GitHub Releases](https://github.com/catinrage/scrim/releases).

The Electron desktop app runs on **ANGLE Vulkan** on Windows (compiling shaders in seconds with automatic fallback to D3D11 if a driver fails), **ANGLE OpenGL** on Linux, and **ANGLE Metal** on macOS.

- **Host for friends:** Open **Main Menu › Host a game**, pick any mode or custom package, and click **Host**. Desktop hosting attempts **UPnP auto port-forwarding** and shows shareable LAN/public addresses in the pause menu (`Esc`). Friends join via **Join a server** or the live **Local network** list.
- **Launch Scrim Tools:** Run `Scrim-Tools.cmd` (Windows), `./Scrim-Tools` (Linux), or pass `--tools`.

### Build & Develop from Source

Requires **[Bun](https://bun.sh/) `1.4.2`** exactly (pinned in `.bun-version` and enforced by `tests/toolchain.test.ts`).

```bash
bun install
bun run dev                  # Local browser dev server (http://localhost:3000)
bun run desktop:build        # Build game + server + Windows x64 package (release/Scrim-win32-x64/)
bun run desktop:install      # Install to %USERPROFILE%\Scrim\ with Scrim & Scrim Tools shortcuts
bun run desktop:build:linux  # Build Linux x64 package (release/Scrim-linux-x64/Scrim)
```

### Headless Dedicated Server

```bash
bun run server --port=4477 --game=tdm --map=harbor --bots=5v5
bun run server --port=4477 --game=strike --map=dust-strike --bots=5v5
bun run server --addon=examples/packages/prism-showcase --port=4477
bun run server:build         # Compile standalone binary: release/server/scrim-server(.exe)
```

Forward **TCP** (WebSocket) and **UDP** (desktop datagrams) on the same port for internet play. Standalone binaries support `scrim-server --version`, `--check-update`, and SHA-256-verified `--update`. See [server/README.md](server/README.md) for `server.cfg`, `rcon`, `sv.pure`, persistent `bans.json`, and console commands.

---

## Architecture & Repository Map

```text
scrim/
├── index.ts                  # Bun dev & production static HTTP entry point
├── games/                    # All 11 first-party scripted game packages (tdm, strike, ctf, battle-royale, heist, …)
├── src/
│   ├── sim/                  # Pure, deterministic 64 Hz simulation (physics, 2.5D LOS, blank scripted runtime, bots, interest)
│   ├── core/                 # smath (fdlibm), seeded RNG streams, events, integrity manifest, build gates
│   ├── render/               # Hand-written WebGL2 renderer, GLSL shaders, 3D FLIR thermal, lighting, bloom/ACES, custom VFX/models
│   ├── audio/                # Procedural WebAudio engine, HRTF spatializer, wall echoes, self-healing guard
│   ├── client/               # Read-only replica driver, IK rig, looks, prediction & smoothing, desktop bridge
│   ├── net/                  # Binary wire codec, delta compression, WebSocket & UDP datagram lanes
│   ├── server/               # Authoritative MatchServer, interest projection, seating, chat, admin console, persistent bans
│   ├── script/               # QuickJS-NG WASM sandbox, host bridge, scrim v1.19 & scrim/std SDKs, SQLite & HTTP bridges
│   ├── packages/             # .scrimpack bundler, SHA-256 verifier, Surface UI & custom asset validation
│   ├── maps/                 # Data-driven map registry & procedural map builders
│   ├── replay/               # .scrim-replay gzipped tape encoder, header validation & seeking
│   ├── editor/ & tools-app/  # Scrim Hammer live WebGL2 map editor & Scrim Tools studio UI
│   └── ui/                   # Main menu shell, settings, console, 100% Scrim Surface Standard HUD (std-hud/) & iframe host
├── server/                   # Headless dedicated server CLI, config loader, RCON & UDP host
├── desktop/                  # Electron main process, FuseV1, integrity check, silent auto-updater, UPnP, bug-report export
├── site/                     # Official VitePress Scrim SDK documentation site (https://catinrage.github.io/scrim/)
├── examples/                 # Reference addon packages (prism-showcase, arena-duel), custom games & scripts
├── types/                    # Public TypeScript SDK declarations (scrim.d.ts, scrim-ui.d.ts)
├── tools/                    # Production bundler, release CLI, replay CLI, Playwright GPU shot harness
├── tests/                    # Automated test suite (~7,850 tests) + byte-exact golden-master regression recordings
└── docs/                     # Architecture contracts, platform plan, release checklist, versioning rulebook
```

- **Contracts & Specs:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · **Platform Plan:** [docs/plan/README.md](docs/plan/README.md) · **Codebase Map:** [docs/plan/repo-map.md](docs/plan/repo-map.md)

---

## Testing & Verification

| Command | Purpose |
| --- | --- |
| `bun run check` | Full green gate: typecheck + full test suite + production bundle (`dist/`). |
| `bun run typecheck` | TypeScript 7 checks across the game, `desktop/`, and shipped custom game examples. |
| `bun run test` | Run the complete test suite across 8 parallel workers (~5 s). |
| `bun run test:wire` | Run serialized wire-protocol and networking integration tests. |
| `bun run desktop:build:check && bun run desktop:check` | Build and boot-test the desktop app (verifies GPU compositing, shaders, and native FPS). |
| `bun run desktop:sound` | Run a muted scripted minute in the desktop app to meter audio buses and verify the audio guard. |
| `bun run desktop:net` / `bun run desktop:host` | End-to-end multi-app networked play and in-app host/join verification. |
| `bun tools/replay.ts record/check <file>` | Record or byte-verify a deterministic match replay. |
| `bun tools/shot.ts <scenario> <outDir>` | Capture GPU-rendered verification screenshots via Playwright. |

---

## Contributing, Releases, Security & License

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for workflow guidelines, engineering invariants, and the contributor license grant.
- **Releases & Versioning:** See [docs/VERSIONING.md](docs/VERSIONING.md) for the 4-segment (`MAJOR.MINOR.PATCH.HOTFIX`) versioning rulebook and [docs/RELEASE-CHECKLIST.md](docs/RELEASE-CHECKLIST.md) for the pre-tag verification and publishing checklist.
- **Changelog:** Release history is tracked in [CHANGELOG.md](CHANGELOG.md).
- **Security:** Report vulnerabilities privately following [SECURITY.md](SECURITY.md).
- **Code of Conduct & Notices:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)

### License

**Source-Available — All Rights Reserved.** You may clone, build, and run Scrim locally for personal, non-commercial use, and fork the repository to submit pull requests. Redistribution, commercial use, hosting commercial derivatives, or rebranding requires prior written permission from `catinrage`. See [LICENSE](LICENSE) for complete terms.
