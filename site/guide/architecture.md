# Platform Architecture

Scrim's platform architecture is organized into three strict layers: **Core Engine → Standard Library → Games**.

```text
┌─────────────────────────────────────────────────────────────────┐
│  GAMES (1st-Party & Community Packages)                         │
│  games/tdm · games/dm · games/elimination · games/ctf · yours/  │
│  scrim.json + server TypeScript + optional Surface UI & assets  │
├─────────────────────────────────────────────────────────────────┤
│  STANDARD LIBRARY (Reusable, Zero Magic)                        │
│  "scrim/std" (Rounds, ScoreMatch, Loadouts, DM Spawns)          │
│  std/hud     (100% Scrim Surface Standard Tactical HUD)         │
├─────────────────────────────────────────────────────────────────┤
│  CORE ENGINE (Deterministic 64 Hz Platform)                     │
│  Blank "scripted" runtime · Physics & 2.5D LOS · Net & Fog      │
│  QuickJS-NG WASM Sandbox · WebGL2 Renderer · WebAudio           │
│  Host Chrome (Main Menu, Pause, Settings, Console, Shift+F8)    │
└─────────────────────────────────────────────────────────────────┘
```

## Zero Privileged First-Party Modes

Shipped games (`games/tdm`, `games/dm`, `games/elimination`, `games/sandbox`, `games/ctf`) run on the **blank `"scripted"` mode** using the exact same `"scrim"` and `"scrim/std"` imports available to every community author.

- The blank `"scripted"` runtime contains **zero hardcoded scoring, win conditions, or round timers**.
- All match state (`phase`, `round`, `scoreLimit`, `timeLimit`, `winner`, `banner`, `hudMode`, `hudHide`, `crosshair`) lives in a plain deterministic JSON state controlled through `match.setState(...)`, `match.setFrozen(...)`, `match.setHud(...)`, and `match.setRelation(...)`.
- If a first-party game needs a capability, it is added to the public SDK so every custom game gains 100% parity.

## Trust & Security Model

Scrim preserves a strict **zero-trust multiplayer boundary** so players can safely join any community server:

| Layer | Where It Runs | Sandbox / Guarantees |
| --- | --- | --- |
| **Gameplay Scripts** (`scripts/*.ts`) | **Server only** (or local loopback server in solo play) | Runs inside QuickJS-NG WASM with per-tick CPU budgets, no filesystem/process access, deterministic `dice` and `math`, and strict replayability. Never shipped to clients. |
| **Custom UI & Standard HUD** (`ui/**`) | **Client** inside `<iframe sandbox="allow-scripts">` | Strict Content Security Policy (`default-src 'none'`, zero network fetches, zero parent DOM access). Communicates strictly over a `MessagePort` via frozen `window.ScrimUI` receiving fog-of-war-filtered snapshots. |
| **Host Chrome** | **Native Client** | Main Menu, Pause (`Esc`), Settings, Console, Chat, Rejoin, and `Shift+F8` emergency UI hide can **never** be overridden or blocked by a custom game. |
| **Custom Shaders** (`shaders/*.frag`) | **Client GPU (WebGL2)** | Statically parsed and validated GLSL ES 3.00 fragment subset (`scrimPost(vec2 uv, vec4 color)`) with strict loop/texture limits. |

## Server-Authoritative Simulation & Prediction

All gameplay authority lives on the 64 Hz server. Client replicas never step the simulation directly:

- **Declarative knobs** (`player.tune`, `rules.set`, `items.define`, `player.setControlMode`, `world.spawnEntity`) are replicated cleanly so movement and aiming remain lag-free under client prediction.
- **Per-client interest filtering** guarantees clients only receive what their player is legally allowed to know (fog of war, team-scoped and owner-scoped `SyncTables` and `show(...)` keys).

## Bit-Exact Determinism

Because Scrim runs at a fixed `64 Hz` (`TICK_RATE = 64`) with deterministic `smath` (`math.*`) and seeded PRNG streams (`dice.*`), two independent runs with the same seed and inputs produce **identical state hashes tick for tick** — enabling lightweight `.scrimreplay` recordings and automated soak testing of custom games.
