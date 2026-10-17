# M10 — Scripting runtime and server script API v1 *(size L; after M4, M5, M3)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Status (2026-10-17): started — the owner said go ("the dev should have control over everything that game offers").**

**Decided with the owner (2026-10-17):**
- **Total control, in six layers:** (1) every number (rules, arsenal, movement, economy, rounds, environment) readable and
  settable, per player where it makes sense; (2) every event — spawn, death, damage before and after armour, heal,
  use, pickup, drop, buy, reload, step, chat, command, round phase, join/leave — observable and, where it is an
  intervention, changeable or cancellable; (3) every thing in the world — spawn, move, give, take, kill, teleport,
  freeze, hide, resize, team, skin; timers, storage, per-player custom data; (4) new content through the same
  registries the built-in content uses — guns, grenades, abilities, statuses, entity kinds, modes, bot brains; (5) the
  player's screen — HUD panels, menus (shop, class pick, vote), announcements, sounds, camera, custom bindable actions,
  scoreboard columns; (6) maps — the map builder from a script, zones and triggers.
- **Game logic runs on the server only** (SourceMod's model); the client draws UI that the server *describes* as widgets
  in the UI kit's look. Client scripts for pure cosmetics: later, sandboxed.
- **Deterministic:** scripts in the sim tick get the sim's dice and `smath`; no clock, no `Math.random`. A replay records
  each script's content hash; a match with scripts replays exactly.
- **Runtime:** picked by a spike (SC1) — isolated QuickJS-WASM against a native realm with budgets — measured at 64
  players and 64 Hz; an endless loop or a throw is stopped and reported, the match goes on.
- **Assets v1:** custom sounds (mp3/ogg) and images (icons, decals); new items' looks composed from the engine's model
  parts with parameters. Custom 3D models later (the engine is procedural: a format of its own).
- **Core systems:** every parameter and every event in v1, and fully custom bot brains; replacing movement physics or
  the renderer later if needed.
- **Packages:** manifest + scripts + sounds + images + maps, versioned and content-hashed; auto-downloaded on joining a
  server and cached; a local `addons/` folder for development and offline play.
- **Audience:** TypeScript modders first (a generated `scrim.d.ts`, hot reload, script errors with file and line, a
  `scrim` CLI to create, run and pack); a visual editor later, with the map editor (M12).

**Tracks (2026-10-17):**
| | Track | Branch | Depends on | State |
| --- | --- | --- | --- | --- |
| SC1 | Runtime spike. **Decided: QuickJS-ng in WebAssembly, one instance per script** (`tools/script-spike/DECISION.md`): runs in the page's V8 too (single player), deterministic across Bun/V8/Windows, 0.6–1.3M calls/s, 64 players × 4 hooks ≈ 0.5–1.1 ms a tick, loops stopped by an interrupt budget, memory capped by the instance's `WebAssembly.Memory` (QuickJS's own limit does not hold), +1 MB. Boundary: sync calls with small data for interventions, events batched once a tick, numeric handles, heavy queries as host natives, state in host storage, replays record the runtime version | `track/script-spike` | — | ☑ |
| SC2 | The hook layer. **Done:** `src/sim/hooks/` (pre/post step, join, spawn, death — cancel survives at 1 hp —, respawn delay, damage before/after armour, heal, status apply/expire, fire, reload, pickup, drop, interact, buy, footstep, noise, round phase — hold/winner —, match end, zone enter/leave), server hooks for chat, `!commands` and team change (`src/server/hooks.ts`); `state.scripts` with per-script dice, data, per-soldier/entity tables and per-key visibility; `ScriptEnv`; events batched to scripts at the tick's end; replays format 3 record script id/hash/runtime. No tick cost (0.16 vs 0.17 ms 5v5). Left for SC3: attach/disable mid-match as replay inputs | `track/script-hooks` | — | ☑ |
| SC3 | `ScriptHost` and API v1, server: load/isolate/budget, layers 1–3 (queries, actions, entities, timers, storage, rules, commands, per-player data); generated `scrim.d.ts`; an API compatibility suite | `track/script-api` | SC1, SC2 | ☐ |
| SC4 | The screen: a widget protocol (panels, text, bars, buttons, menus, markers, announcements), sounds and images from a package, camera, custom actions and bindings, scoreboard columns | `track/script-ui` | SC3 | ☐ |
| SC5 | Content from scripts: guns, grenades, abilities, statuses, entity kinds, modes, bot brains through the registries; looks composed from model parts | `track/script-content` | SC3 | ☐ |
| SC6 | Packages: manifest, `addons/`, download on join with hash cache, hot reload, the `scrim` CLI (new, run, pack) | `track/script-packages` | SC3 | ☐ |
| SC7 | Maps from scripts: the builder API, zones and triggers | `track/script-maps` | SC3 | ☐ |
| SC8 | Examples (gun game, one in the chamber, knife arena, zombie infection, prop hunt, VIP escort, low gravity, team balance) and the guide + API reference | `track/script-docs` | SC4–SC7 | ☐ |

**Lead's notes (2026-10-01).** Later, after networked play. The language is decided by the owner: TypeScript/JavaScript
(D4). The spike in M10.1 only picks the runtime.

---

- [ ] **M10.1 Spike (decides D4):**
  - Compare QuickJS-WASM, Lua-WASM (wasmoon) and native-with-a-frozen-facade on: isolation (CPU, memory, interrupts), call overhead (target ≥ 100k handler calls/s), determinism, TypeScript authoring experience, startup, and package size.
  - Write up the decision.
- [ ] **M10.2 The F8 hook layer inside the sim:** pre/post step, damage, heal, spawn, death, item use, pickup, buy, chat, command, round phase. Ordered `HookList`s (`src/sim/hooks.ts` is the seed).
- [ ] **M10.3 `ScriptHost`:**
  - load, isolate and budget scripts
  - disable and report on throw or overrun
  - a deterministic environment (seeded RNG, tick time)
  - scripts run on the server only
- [ ] **M10.4 API v1** (§5.13): events, hooks, queries, actions, timers, storage, cvars and commands. A generated `.d.ts`; an API compatibility test suite; semver.
- [ ] **M10.5 Example scripts:** gun game, one in the chamber, knife arena, zombie infection (lite), low-gravity grenades, team balance.
- [ ] **M10.6 Docs:** a scripting guide and API reference.

**Acceptance:**
- The examples run on a dedicated server and in single player.
- An infinite loop or throwing script is stopped and reported while the match continues.
- The API compatibility suite passes.
