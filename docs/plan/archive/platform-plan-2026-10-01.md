# Scrim — Platform Plan

**From a sandbox shooter to a base game that many games are built on**

| | |
| --- | --- |
| Name | **Scrim**, formerly **Echo Strike**. The owner chose the new name. In gamer slang a *scrim* is a practice match, which fits a platform of community servers and custom games. |
| Status | Proposed. Written 2026-10-01 against `main` at commit `b8c285b` (2026-09-30). |
| Rename status | **Done in the code** on branch `claude/brave-mendel-560gb5` (commit `7688837`, 2026-10-01); merge it into `main` before starting other work. The package, page, debug API (`window.__scrim`), saved-settings key (with a migration from the old one), temp folders and living docs now say Scrim. Still to do by the owner: rename the GitHub repository (still `catinrage/echo-strike`) and check that the name is free to use. Paths and line numbers elsewhere in this plan are as of `b8c285b`, i.e. before the rename. |
| Audience | The project owner and the AI agents who implement it. This document is self-contained: you need nothing but this file and the repository. |
| Supersedes | `PLAN.md` (the original sandbox plan, finished) and the task queue in `docs/ROADMAP.md`, from Phase 9 onward. Both stay in the repo as history. |

---

## 0. How to use this document

1. Read §1 (what we're building), §2 (where the code is today), §3–§5 (principles, decisions, target architecture).
2. Work milestone by milestone (§6). Each milestone has:
   - work packages (WPs) with checkboxes
   - acceptance criteria
   - dependencies
   - a size
3. WPs inside a milestone can run in parallel unless marked otherwise.
   - **Exception:** M0.1 (pin the toolchain) runs first, before any other work. M0.2 (the rename to Scrim) is already done; see its note.
4. Known defects are listed in **Appendix A**, each with a location, a fix, and the milestone that owns it.
   - In the text, a reference like **A/K3** means Appendix A, item K3. A bare ID in a milestone (e.g. "A1", "C5") also refers to Appendix A.
   - Line numbers are as of `b8c285b`. If they have moved, search for the symbol.
   - **Re-verify every defect before fixing it.** Some may have been fixed since.
5. Follow §7 (working agreements and definition of done) for every change.
6. Keep this document current:
   - Tick WPs as they land.
   - Record decisions in §4.
   - Update the milestone status table below.

### Milestone status

| ID | Milestone | Phase | Size | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| M0 | Rename to Scrim, guardrails and toolchain | A — Trustworthy base | M | — | ☐ |
| M1 | Known-defect burn-down | A | L | M0 | ☐ |
| M2 | One rule, one implementation | A | L | M0 | ☐ |
| M3 | Pure sim inputs, state and replays | B — Become a base | L | M0 | ☐ |
| M4 | Content sets and the package architecture | B | XL | M0, M3 | ☐ |
| M5 | Gameplay kits | B | XL | M4 | ☐ |
| M6 | **Strike** — the reference game (bomb defusal) | B | L | M5, M2 | ☐ |
| M7 | Client/server split (in-process) | C — Multiplayer | XL | M2, M3, M4 | ☐ |
| M8 | Networked play | C | XL | M7 | ☐ |
| M9 | Dedicated server and hosting | C | L | M8 | ☐ |
| M10 | Scripting runtime and server script API v1 | D — Extensibility | L | M4, M5, M3 (M9 for remote servers) | ☐ |
| M11 | Bot scripting API | D | M | M10, M2 | ☐ |
| M12 | Map format v2 and in-browser editor | D | L | M4 | ☐ |
| M13 | Content packs and distribution | D | M | M4, M8, M12 | ☐ |
| M14 | **Heist** — the no-weapon game | E — More games | L | M5, M2 (M8 for co-op) | ☐ |
| M15 | **Lanes** — top-down shooter-MOBA prototype (gated) | E | XL | M5, M8 (M16 helps) | ☐ |
| M16 | Big worlds (chunked maps, scale) | E | XL | M4 | ☐ |
| M17 | **Battle royale** | E | XL | M16, M9, M5 | ☐ |
| P | Performance and platform coverage (cross-cutting) | all | ongoing | M0 | ☐ |
| S | Security (cross-cutting) | all | ongoing | M0 | ☐ |

**Sizes** are relative: S ≈ a few work packages; M ≈ one milestone of a few parallel tracks; L ≈ several tracks; XL ≈ many tracks, with a design step first.

```mermaid
graph LR
  M0 --> M1 & M2 & M3 & P & S
  M3 --> M4
  M0 --> M4
  M4 --> M5 --> M6
  M2 --> M6
  M2 & M3 & M4 --> M7 --> M8 --> M9
  M4 & M5 & M3 --> M10 --> M11
  M2 --> M11
  M4 --> M12
  M4 & M8 & M12 --> M13
  M5 & M2 --> M14
  M5 & M8 --> M15
  M4 --> M16 --> M17
  M9 & M5 --> M17
```

---

## 1. Vision

**Scrim becomes a base game: an engine plus gameplay kits plus tools. Many games are built on it as packages.** Each game is presented under the brand, e.g. "Scrim: Strike", "Scrim: Heist".

- **Built by the owner and AI agents:** first-party game packages, written in TypeScript in this repository.
- **Built by players and server operators:** custom games on their own servers, in the spirit of Counter-Strike's community servers (CS2D Lua, AMX Mod X, SourceMod).
  - Server-side scripts (game rules, events, commands).
  - Bot scripts (custom AI).
  - Data packs (items, maps, looks).
  - Operators host their own dedicated servers.

**Target games, all on the same base:**

| Package (working title) | What it is | Why it matters |
| --- | --- | --- |
| **Sandbox / TDM / DM** | Today's game, unchanged, as packages | Proves the migration loses nothing |
| **Strike** | Counter-Strike-style bomb defusal: rounds, economy, buy menu, bomb, sites | The reference game: closest to what exists; forces rounds, economy and objectives |
| **Heist** | A **no-weapon** co-op stealth game: thieves vs guard bots at night; light, darkness and noise are the mechanics | Proves the base isn't bound to guns; uses the engine's strongest features (sight, light, sound) |
| **Lanes** | A **top-down shooter-MOBA** (think Valve's Deadlock, seen from above): heroes with a weapon and abilities, lanes, creeps, towers, levels, a shop | Forces stats, abilities and AI at scale. Exploratory, with a go/no-go gate. |
| **Battle royale** | 64–100 players on a big map, a shrinking zone, loot, vehicles | Forces big worlds and many-player networking |
| **Custom games** | Anything operators script: gun game, zombies, knife arena, races… | The community surface |

**The engine's identity, which every package inherits:**
- the straight-down perspective camera
- walls ray-cast through a tile height field, with the **2.5D line rule** (§2.4)
- real light and shadow, and a fog of war derived from them
- sound made visible as rings
- procedural materials and SDF-drawn characters
- cinematic post-processing

**Non-goals for this plan:**
- First-person rendering. Every game uses the top-down camera. A first-person mode would need a second renderer and is a separate future decision.
- Accounts, progression, matchmaking services, monetization.
- Mobile touch controls.
- Code downloaded to clients. Clients only ever receive data (§4, D5).
- The tank. It is on hold by the owner's decision ("ignore tanks for now").

---

## 2. Where the project is today (as of `b8c285b`, 2026-09-30)

### 2.1 Summary

The project, called **Echo Strike** until this plan (the repository is `catinrage/echo-strike`), is a top-down tactical shooter in the spirit of CS2D. It is drawn like its sister project "Sonic Sense": an overhead perspective camera, walls ray-cast through a tile height field, procedural materials, SDF soldiers, a sun with soft shadows and up to 16 shadowed lights, a fog of war from the same occlusion rows, and bloom, ACES tone mapping, grain and shock distortion.

| | |
| --- | --- |
| **Stack** | Bun + TypeScript (TypeScript 7 for type checking). Hand-written WebGL2 and WebAudio. No engine or framework. |
| **Size** | ~107k lines in `src/` (738 files); ~47k lines of tests (2,469 tests in 270 files); ~16k lines in `tools/`; ~926 KB of Markdown docs |
| **History** | 1,139 commits in four days (2026-09-27 → 09-30), 498 of them merges from 61 parallel `track/*` branches, merged by a "lead" agent. Velocity was very high; consolidation was low (see §2.7). |

**Features that exist**
- **Maps:** Dust Valley (192 × 128 m, the default), Dust Yard (64 × 48 m), test-yard.
- **Modes:** Sandbox, Team Deathmatch, Deathmatch.
- **Arsenal:** CS2's arsenal, with CS2's numbers: 9 pistols, 7 SMGs, 4 shotguns, 8 rifles, 4 snipers, M249, Negev, M134.
- **Melee:** knife, machete, chainsaw.
- **Special weapons:** laser rifle, flamethrower, portal gun, riot shield, taser.
- **Grenades and explosives:** HE, flash, smoke, Molotov, gas, flare, RPG-7, M32.
- **Deployables:** AP mine, AT mine, tripwire, satchel.
- **Kit:** bandage, medkit, ammo box, gas mask, night vision, thermal goggles.
- **Emplacements and drone:** MG nests, mortar pits, a piloted quadcopter drone.
- **Vehicles:** a pickup, and a Humvee with an M2 turret.
- **Environment:** weather (wind, mist, rain, storm, snow, blizzard), time of day and moonlight.
- **Soldiers:** crouch, aim punch, four skins per team.
- **Bots:** four difficulty levels; they use most items.
- **Teams:** any number of teams with relations (allies, enemies, neutral, free-for-all).
- **Sandbox tools:** a panel (F1) with Give, take control of any soldier, slow motion and debug views.

### 2.2 How to run and test

```bash
bun install
bun run dev            # http://localhost:3000
bun run test           # = bun test --parallel=8 (needs a recent Bun; see A/K3)
bun test <file>        # one file
bun run typecheck      # tsc --noEmit (TypeScript 7)
bun run build          # production bundle in dist/
bun tools/shot.ts <scenario> <outDir>   # Playwright screenshot harness (see below)
```

**URL options:**
- `?map=dust-yard|dust-valley|test-yard`
- `?bots=3v3` (default `0v1`)
- `?ai=0`
- `?difficulty=easy|normal|hard|expert`
- `?mode=tdm|dm` with `&limit=N&minutes=M`
- `?solid=0`
- `?noreload=1`
- `?teams=…`, `?ffa`

**Shot harness:**
- `tools/shot.ts` drives `window.__echo` (the debug API, `src/client/debug.ts`; renamed `window.__scrim` by M0.2) through scenarios in `tools/scenarios/`.
- It currently assumes Chrome at `/usr/bin/google-chrome` and WSL with d3d12; see A/K7.

### 2.3 Repository map

| Path | What |
| --- | --- |
| `index.ts` | Bun dev server: HTML import of `src/index.html`, plus a dev-only `POST /__bench` route (`tools/bench-route.ts`) |
| `src/main.ts` | Boot: renderer, input, `Game`, `window.__echo` (becomes `window.__scrim` in M0.2) |
| `src/core/` | Events emitter, RNG, math, noise, input (keyboard, mouse, gamepad) |
| `src/sim/` | **The simulation.** Pure TS, fixed **64 Hz**, seeded, no DOM, WebGL, clock or `Math.random`. Driven by per-soldier `Command`s; emits typed events. Key files and folders below. |
| `src/sim/sim.ts` | `Sim`: `step(commands)`, sandbox actions (`give`, `refill`, `spawnVehicle`, `addSoldier`, `removeSoldier`, `takeControl`, `setSkin`, `reset`), `rules` setter, `stateHash`, `events`, `log` |
| `src/sim/state.ts` | `SimState`: `tick`, `time`, `rng`, `nextId`, `rules`, `soldiers`, `entities`, `nextMapId`, `tiles`, `sightings`, `nextItemUid`, `teams`, `relations`, `mode`. Also `Soldier` (~60 fields), `SimRules`, `BotBrain` |
| `src/sim/command.ts` | `Command` and the `BUTTON` bits; `sanitizeCommand` |
| `src/sim/events.ts` | `SimEventMap`: ~84 event types (`shot`, `hit`, `death`, `explode`, `area`, `vehicleHit`, …) |
| `src/sim/registry.ts` | `Registry<T>`: append-only, JSON-validated, deep-frozen definitions by id; `contentHash`; `TEST_PREFIX = "test-"` |
| `src/sim/content/` | Content registries: `ITEMS` (68), `AMMO` (23), `PROJECTILES` (15), `AREAS` (6), `STATUSES` (10), `DAMAGE_TYPES` (12), `PROFILES` (9), `VEHICLES` (2), `EMPLACEMENTS` (2), `DRONES` (1), `MINES` (3), `TEAMS` (4), `ACTORS` (1), `BOT_DIFFICULTIES` (4). The arsenal is in `content/arsenal/`, with a CS2 unit conversion in `cs2.ts`. |
| `src/sim/world/` | The entity store (`World`), the kind registry (`ENTITY_KINDS`), tick phases, a 4 m spatial hash, interaction, bodies, OBBs, blockers |
| `src/sim/damage/` | `applyDamage` (the one damage path), resistance profiles, statuses (burning, bleeding, gassed, blinded, deafened, dazed, stunned, numb, mending, spotted), heal, tile damage (all materials unbreakable today) |
| `src/sim/items/` | Item behaviours: trigger gate, hitscan, melee, throw, zoom, beam, stream, launcher, bursts, charges, spin, heat, modes, toggles, worn equipment, consume, deploy, detonate. Also the inventory by categories, weight, reload, switching. |
| `src/sim/projectiles/` | Motions (bounce, ballistic, rocket), swept flight, payloads (blast, flash, area, stun), launch solving, blast reach |
| `src/sim/areas/` | Smoke, fire, fire patch, gas, flare and zone; flood fill that never crosses walls; drift; smothering |
| `src/sim/deployables/`, `seats/`, `drone/`, `vehicles/`, `portals/`, `melee/`, `supply/` | The frameworks named |
| `src/sim/teams/` | Team relations; `GameModeDef` + `MODES` (sandbox, tdm, dm); `match.ts` (score/clock matches); `actors.ts` |
| `src/sim/bot*.ts` | Bots: senses, navigation (A*), difficulty, grenades, mines, kit, launchers, drone, vehicles, hazards, stance, shield, stun, operator |
| `src/sim/los.ts`, `hitscan.ts`, `team-sight.ts`, `dark-sight.ts`, `thermal-sight.ts`, `roofs.ts` | Sight and line rules |
| `src/maps/` | `dust-yard.ts` (an ASCII map with a legend), `dust-valley/` (built with the map builder), `builder/`, `test-yard.ts` |
| `src/client/game.ts` | `Game` (670 lines): the loop, input → command, rules sync, camera, systems, session (restart, take control) |
| `src/client/system.ts` | The `ClientSystem` interface and `ClientContext`. The context exposes the **mutable** `Sim` to every system. |
| `src/client/systems/` | 92 files. ~37 systems registered per track in `registry-*.ts` and assembled in `index.ts` (`SYSTEM_FACTORIES`): effects, audio, soldiers, HUD, fog, weather, vehicles… |
| `src/client/rig/` | The CPU-side soldier animation (IK, gait, reloads, deaths) |
| `src/client/looks/` | Presentation registries keyed by definition id: item looks, parametric models (packed into the model atlas), vehicle, drone and emplacement looks, team looks |
| `src/client/renderers/` | Entity renderers by kind (`ENTITY_RENDERERS`) |
| `src/client/visibility.ts`, `sight.ts` | The client's fog-of-war queries (`canSee`, `canSeeSoldier`) built on the sim's rules |
| `src/render/` | WebGL2 renderer: `renderer.ts` (742 lines), `gl.ts`, passes (occlusion, decals, scene, entities, particles, overhead, weather, heat, shock, bloom, composite), and 63 GLSL programs in `glsl/` as TS template strings |
| `src/audio/` | WebAudio synthesis: engine, director (events → cues), echoes, loops, ambience, weather |
| `src/ui/` | DOM HUD, kill feed, scoreboard, radar, menus, sandbox panel, drone feed, prefs (localStorage) |
| `tests/` | `bun:test` suites; `golden/` (a byte-exact event-log golden master: 15 scripts); fixtures (`sim-fixtures.ts`, `game-fixtures.ts`) |
| `tools/` | `build.ts`, `shot.ts` and `scenarios/`, `fxc-bench.ts` (Windows shader compile benchmark), `glsl-cost.ts`, `render-sounds`, `crowd.ts`, `perf-diff.ts` |
| `docs/` | `ARCHITECTURE.md` (contracts, 157 KB), `ROADMAP.md`, `design/foundation.md` (the registry design, 259 KB), `tracks/*.md` (per-area notes with "Open issues"), `plan-status.md` (stale) |

### 2.4 Key concepts and contracts

- **The 2.5D line rule.**
  - Tiles are 1 m, with heights: low ≈ 0.95 m, wall 2.2 m, tall 3.0 m.
  - A solid blocks a line (bullet, sight, blast, light) only where the line's height at that tile is below the tile's top.
  - Bullets fly chest-to-chest at 1.2 m; eyes are at 1.6 m.
  - Covered tiles have roofs at 2.2 m.
- **`Command`** (per soldier per tick): `moveX`, `moveY`, `aimAngle`, `aimDist`, `buttons` (a bitmask), `slot`, plus optional `aimZ`, `item`, `equip`, `seat`.
  - `BUTTON` bits: Fire, Alt, Reload, Use, Walk, Flashlight, Next, Prev, Last, Respawn, Drop, Crouch, Gadget, …
  - These are **shooter-specific**.
- **`GameModeDef`** (`src/sim/teams/modes.ts`): `id`, `name`, `teams`, `relations?`, `rules?`, `options?`, `setup()`, `loadout(ctx, s: Soldier, st)`, `spawnAt(ctx, s: Soldier, st, joining)`, `respawnDelay()`, `onKill()`, `onDeath?()`, `frozen?()`, `tick?()`. Every hook takes a `Soldier`.
- **`ActorDef`** (`src/sim/content/actors.ts`): only `"soldier"` exists. It has `radius`, `crowdRadius`, `hp`, `profile`, `speed`, `stance`, `carries` (inventory categories), `brain: "soldier"`.
- **Entities.**
  - `{ id, kind, pos, vel, angle, owner, team, hp, data }` in one store, with a kind registry (step function, phase, collision shape, damage response).
  - Each kind declares `roundScoped`, but **nothing reads it** (A/A5).
- **Hooks** (`src/sim/hooks.ts`): `HookList` with `add(fn, order)`. Only `damage` and `heal` hooks exist. The planned "F8 hook layer" (pre/post step, spawn/death, item use) is not built.
- **`MapDef`** (`src/sim/map-types.ts`): ASCII rows plus a legend, `props`, typed `entities` placements, a `roads` graph, `lookouts`, `radarRange`.
- **Client:**
  - `ClientSystem` instances subscribe to sim events and `draw(ctx, frame, DrawLists)` into a `FrameBuilder`.
  - The builder produces a `FrameView` for `Renderer.render()`.
  - Hits are shown when the visual tracer arrives (`client/tracer.ts`).
  - Fog of war: enemies, and their effects, that the local eye can't see are not drawn.
- **Debug API** `window.__echo` (type `EchoDebug`; both renamed by M0.2): `debugStep`, `hold`, `teleport`, `setAim`, `camera`, `restart`, `timeOfDay`, `dump`, `arm`, `give`… It is installed in production builds too (A/H7).
- **Naming trap:** "echo" also means **acoustic wall echoes** in `src/audio/` (`echoes.ts`, `EchoTap`, `EchoMap`, `ECHO_RADIUS`, …). That is not the project name. See M0.2.

### 2.5 Strengths to keep

- **Determinism hygiene in the sim:** no `Math.random`, clocks or DOM; seeded per-shot jitter. A JSON snapshot loaded into a fresh `Sim` reproduces all 15 golden scripts.
- **Content as validated, frozen, hashed data;** behaviour looked up by definition kind, not by id.
- **Solid geometry:**
  - swept flight with no tunnelling at 150 m/s
  - OBB math fuzzed against brute force
  - IK fuzzed (200k solves) with no NaN
- **Engineering answers to Windows shader-compile cost:** on-demand program builds, parallel compile, weather-free variants, an FXC cost budget test, `tools/fxc-bench.ts`.
- **Broad tests** (719 of 738 source files are loaded by tests), the golden master, and twin-sim lockstep tests.

### 2.6 Lessons from the history (the struggles)

1. **Windows shader compile times** (Chrome → ANGLE → D3D11 → FXC).
   - The worst programs: ~50 s, `scene:clear` 205 s, the model loop 34 s.
   - The fixes: scene split into 4 programs, soldiers drawn in 3 passes through a "body scratch", on-demand builds behind a loading bar.
   - **Every new shader feature must respect the FXC budget** (`tests/shader-budget.test.ts`).
2. **Windows-only draw failure.**
   - ANGLE's dynamic-index helper was emitted twice, so FXC rejected the occlusion pixel shader at draw time.
   - Lights shone through walls and the fog of war vanished for ~23 h (commit 3acde69 → fix ca1cd1b), until the owner noticed.
   - Nothing checked GL errors and nothing compiled shaders in CI.
3. **The 2.5D rule had to be re-applied everywhere:** smoke, blasts, fireballs, blood, corpses and the laser each leaked through walls and were fixed one by one. **Lesson:** one rule needs one implementation (Principle 3).
4. **Frame-time garbage** (230 → 150 KB/frame), adaptive-resolution flapping, DOM thrash.
5. **Scope:** the sandbox plan said "everything else waits"; four days later it was a combined-arms sandbox.
6. **Process at speed:**
   - ~150 merges/day with hand-resolved conflicts in shared registries (`tools/scenarios/index.ts`, `src/audio/cues.ts`, `src/sim/events.ts`) and docs.
   - Docs drifted within days.
   - Harness timeouts were raised to absorb machine contention.

### 2.7 Health at audit time (Bun 1.3.11, TypeScript 7.0.2)

- `tsc --noEmit` ✅. `bun run build` ✅ (1.8 MB minified; no type check, no sourcemaps).
- `bun run test`: 2,466 pass, **3 fail**.
  - One is a real **test-isolation bug** (A/K2).
  - Two are caused by a Bun 1.3.11 engine bug; the Bun version is not pinned (A/K3).
- **No CI, no git hooks, no merge gate** (A/K1).
- An audit of the whole codebase found ~150 defects and risks. They are listed in Appendix A and assigned to milestones.

---

## 3. Principles (non-negotiable)

1. **Server-authoritative.**
   - The server's sim is the truth. Clients predict only their own soldier and correct to the server.
   - **Single player runs an in-process "listen server"** through the same replication path as online play. There is one code path.
2. **The sim's only inputs are tick-stamped, logged inputs:** player commands, match actions (sandbox, admin, buy, vote) and rule changes.
   - Nothing pushes values into sim state from outside the tick: not the client, not settings, not the frame rate.
   - Everything is replayable.
3. **One rule, one implementation.**
   - Sight, hearing, darkness, roofs, movement, damage, inventory invariants and lifecycle resets are each implemented once.
   - Bots, fog of war, effects, audio, UI, networking and scripts **ask** that one implementation.
   - Lint tests forbid bypassing it.
4. **Data first.**
   - Everything a game is made of is a definition in a registry: items, actors, abilities, statuses, shops, phases, objectives, maps, looks, sounds.
   - Registries are **scoped per match** ("content sets" built from the enabled packages), not global singletons.
5. **Packages, not patches.**
   - A game is a package with a manifest.
   - The engine knows nothing about any specific game.
   - Kits are optional building blocks.
   - Dependencies point only downward: engine ← kits ← games.
6. **Fairness by construction.**
   - Bots, scripts and players perceive through the same perception service.
   - The server only sends a client what that player may know. "No wallhacks by design."
7. **Fail visible, degrade gracefully, fail closed.**
   - Optional features degrade.
   - Core failures report clearly.
   - Security-relevant defaults fail closed (the fog of war, permissions).
8. **Machine-enforced rules.** CI gates every merge. Invariants are tests, not prose: registry coverage, field widths, import cycles, layer rules, docs links, perf budgets.
9. **Data to clients, code on servers.** Clients never execute downloaded code. Custom content reaches clients as data only.
10. **Keep the look.** The camera, the 2.5D rule, light and fog, procedural materials, and SDF characters are the identity every package inherits.

---

## 4. Decisions

These are recommendations; the owner confirms or changes them. Record each outcome here.

| # | Decision | Recommendation | Why |
| --- | --- | --- | --- |
| D1 | Networking model | **Server-authoritative snapshots + client prediction of the local soldier + lag compensation + interest management.** Not lockstep. | This is what Counter-Strike, MOBAs and battle royales use. It tolerates engine float differences and supports hidden information. |
| D2 | Single player | **In-process listen server** over a loopback transport | One code path; networking bugs show up in single player |
| D3 | Camera | **Top-down only.** First-person is out of scope. | The renderer (a height-field ray cast for a camera looking straight down) is built for it |
| D4 | Script language and runtime | **TypeScript/JavaScript in an isolated runtime on the server.** Candidate: QuickJS compiled to WASM. Alternative: Lua via WASM (CS2D-like). Decide with the spike in M10. | Same language as the engine, typed API (`.d.ts`), CPU and memory limits, determinism |
| D5 | What clients receive | **Data only** (definitions, maps, data-defined looks, sound recipes, HUD layouts), never code | Security. Looks are already data (parametric models), so custom content can still be rich. |
| D6 | Transport | **WebSocket first** (Bun native), behind a `Transport` interface. Evaluate WebTransport/WebRTC datagrams in M8. | It works today. Measure head-of-line blocking under loss before adding complexity. |
| D7 | Determinism scope | **Bit-exact within the server's engine** (Bun/JSC) for replays, golden masters and tests. Cross-engine agreement (browser V8) is **not required**; clients correct to snapshots. Hashes must be canonical (A/H4). | Measured: `Math.hypot`, `atan2`, `exp`, `sin`, `cos` differ between JSC and V8 on up to 35% of inputs |
| D8 | Content scoping | **Per-match content sets** built from packages; no runtime mutation of global registries | Packages must not see each other's items; fixes test pollution (A/K2) |
| D9 | Code layout | `src/engine/`, `src/kits/`, `src/games/`, `server/`, done as **one scripted move during a merge freeze** (M4.4) | Many parallel agents; a gradual move would cause months of conflicts |
| D10 | MOBA | **Prototype with a go/no-go gate** (M15) | The owner called it "just an idea" |
| D11 | Big maps | **Chunked world** (M16), only when battle royale is confirmed | Today's maps (~200 m) already exceed the guaranteed texture size |
| D12 | Reference game | **Strike** (bomb defusal) | Closest to existing content; forces rounds, economy and objectives |
| D13 | Bun version | **Pin exactly** (`packageManager`, `engines`, `.bun-version`) to the version that wrote `bun.lock` | `bun.lock` is `lockfileVersion: 2` and `--parallel` is used; Bun 1.3.11 can read neither. Believed to be a 1.4.x release: run `bun --version` on the machine that last wrote the lockfile. |
| D14 | Scripts' trust model | Like SourceMod: **the operator chooses and trusts the scripts.** Isolation is for robustness (hangs, crashes, budgets), and data sent to clients is validated. | Servers are self-hosted by operators |
| D15 | Name | **Scrim** (decided by the owner; replaces "Echo Strike"). Games are presented as "Scrim: \<game\>". New code, env vars, storage keys and globals use the `scrim` / `SCRIM_` / `__scrim` prefix. Renamed in M0.2. | The old name was shooter-specific ("Strike") and tied to the sister project ("Echo"). "Scrim" (a practice match) suits a platform of community servers and custom games. |

---

## 5. Target architecture

### 5.1 Layers

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ GAMES (packages)  sandbox · deathmatch · strike · heist · lanes · royale · …   │
│   rules (modes, phases), content, maps, bots, HUD widgets, input map, looks     │
├───────────────────────────────────────────────────────────────────────────────┤
│ KITS (opt-in)     actors · inventory/items · weapons(arsenal) · abilities ·     │
│   stats/modifiers · damage/status · projectiles · areas · deployables ·         │
│   vehicles · seats · drone · economy/shop · rounds/phases · objectives ·        │
│   units (AI entities) · bots/brains · spectating                                │
├───────────────────────────────────────────────────────────────────────────────┤
│ ENGINE            sim core (tick, entities, events, hooks, RNG streams,         │
│   inputs/actions, snapshots) · world (tiles, 2.5D line rule, collision,         │
│   pathfinding, roofs) · perception (sight, hearing, light/dark) ·               │
│   net (protocol, replication, prediction, interest) · client (loop, client      │
│   world, interpolation, camera, input actions, systems host) · renderer ·       │
│   audio · UI kit · script host · tools (harness, editor)                        │
└───────────────────────────────────────────────────────────────────────────────┘
```

**Dependency rules, enforced by a lint test:**
- `engine` imports nothing from `kits` or `games`.
- `kits` import `engine` and other kits they declare, never `games`.
- `games` import anything.
- `engine/render` never imports `engine/client` game content. Models and materials are passed in at level setup.

**Target directories:**

```
src/engine/{core,sim,world,perception,net,client,render,audio,ui,script}/
src/kits/<kit>/{sim,client,ui,audio,content}/
src/games/<game>/{manifest.ts, modes/, content/, maps/, bots/, client/, ui/, input.ts, README.md}
server/{main.ts, config.ts, rcon.ts}
tools/  tests/  docs/
```

### 5.2 Game package manifest

```ts
export interface GamePackage {
  id: string;                    // "strike"
  name: string;
  version: string;               // semver
  engineApi: string;             // "^1": which engine/script API it targets
  depends: string[];             // other packages/kits: ["core-soldier", "arsenal-cs2", "economy", "rounds", "objectives"]
  content: ContentContribution;  // definitions added to a match's content set (items, actors, abilities, statuses, shops, phases…)
  modes: GameModeDef[];          // e.g. "defusal", "practice"
  maps: MapRef[];                // maps this package ships or supports
  input: InputMap;               // action names → default bindings (keyboard, mouse, gamepad)
  client: {
    systems: SystemFactory[];    // client systems this package adds
    hud: HudLayout;              // declarative widget layout
    looks: LookContribution;     // item/actor/entity looks, models, materials, icons
    sounds: SoundContribution;   // cue recipes
  };
  bots?: BrainDef[];             // bot brains this package registers
  scripts?: ScriptRef[];         // server scripts (operator packages; M10)
}
```

- A match is created from `{ packages, mode, map, options }`.
- The engine builds a **content set** (§5.3), validates it, computes its hash, and hands it to the `Sim` (as `ctx.content`) and to the client.
- In the browser: `?game=strike&mode=defusal&map=dust-strike`. On a server: its config file.

### 5.3 Content sets

`createContentSet(packages)`:
- returns one object holding every registry: items, ammo, projectiles, areas, statuses, damage types, profiles, actors, abilities, shops, vehicles, emplacements, drones, mines, teams, modes, difficulties, brains, plus the client-side look registries
- runs `validateContent(set)`:
  - every string reference resolves
  - numeric relations hold (e.g. heat unlock < lock; reload stage shares are consistent)
  - every definition has a look or an explicit `look: "none"`
  - model-atlas limits are respected
- computes `contentHash(set)`, which the server and client compare in the handshake

Sim code reads `ctx.content.items.get(id)` instead of importing global `ITEMS`. Tests build small sets. **There is no global mutation.**

### 5.4 Actors and components

Today's `Soldier` has ~60 gun-centric fields. The target is an **actor** with a core plus optional components:

- **Core:** `id`, `actor` (def id), `team`, `x`, `y`, `vx`, `vy`, `facing`, `alive`, `controller` (human/bot/script), `stats`.
- **Components** (declared by `ActorDef.components`):
  - `hands` (inventory, items, hand state)
  - `stance` (crouch)
  - `abilities`
  - `statuses`
  - `seat`
  - `rig` (presentation: `soldier`, `creature`, `simple`)
- A no-weapon game uses actors without `hands`.
- **Migration path (no rewrite):**
  1. Add `components` to `ActorDef`, with the soldier having all of them.
  2. Make each sim path check the component it needs.
  3. Add new actor definitions (the Heist thief and guard, Lanes heroes).
  4. Narrow `GameModeDef` hooks to `Actor` where they don't need hands.
- **Units:** non-player AI bodies (creeps, towers, turrets, guards in large numbers) are **entities of a `unit` kind** with a body, hp/profile, team, perception and lightweight behaviours. They are damageable by everything that damages soldiers (one `Body` interface for damage, targeting and sight).

### 5.5 Input actions

- Every top-down game keeps `move` and `aim` (`moveX/Y`, `aimAngle`, `aimDist`, `aimZ`).
- `buttons` becomes **a package-declared action set** of up to 32 named actions with default bindings, keycap labels and gamepad mappings. Today's `BUTTON` bits become the shooter set (`fire`, `alt`, `reload`, `use`, …).
- Add `Command.target?: { x, y } | { entity: id }` for abilities and shops.
- Kits interpret actions by name through the package's input map.
- A rebinding UI reads the input map.

### 5.6 Stats and modifiers

- An attribute registry: `maxHp`, `armour`, `speed`, `mana`, `maxMana`, `hpRegen`, `manaRegen`, `damageAmp`, `cooldownReduction`, `attackSpeed`, `visionRange`, `hearing`, `stealth`, ….
- **Modifiers:** add, multiply or override, with a stacking rule, a source (status, item, ability, level, mode) and a duration.
- Evaluated deterministically and cached per tick.
- Today's ad hoc `statusMod(s, "hearing")` / `movement` / `spread` mods become stats.

### 5.7 Abilities (built on the item framework)

An ability is an item-like definition in an `ability` category:
- **Costs:** mana and/or charges.
- **Cooldown:** stored on the instance.
- **Targeting:** self, point, direction, unit, area.
- **Cast type:** instant, cast time, channel (reuse `Soldier.busy` channels).
- **Effects:**
  - launch a projectile (reuse the projectile framework)
  - spawn an area (reuse areas)
  - apply a status or modifier
  - dash or blink (through the shared movement helper)
  - heal or shield
- Plus bot hints, a HUD ability bar widget and a look (icon, VFX style, sounds).

### 5.8 Economy and shop

- **Wallets:** per player and/or team.
- **Income rules as data:** kill rewards by weapon class; round win and loss ladders; gold over time; last hits.
- **Shop definitions:** catalogue, prices, and availability by phase, zone, team and level.
- **`buy` / `sell` match actions,** validated by the sim. Refunds within the buy window.
- **A generic shop UI widget** driven by the shop definition.

### 5.9 Rounds and phases

- A **phase machine:** warmup → freeze/buy → live → round end → (halftime/swap) → match end, with timers.
- Each phase can freeze or limit actions.
- **Round-scoped cleanup** (honour `roundScoped`).
- One **exhaustive `resetForSpawn`:** seat, channel, hands, statuses, put-away state.
- Team swap, spectating the dead, round history, MVP.
- `src/sim/teams/match.ts` (score/clock matches) is the starting point.

### 5.10 Objectives

Entity kinds and data:
- **A carried objective item** (the bomb): drop on death, pick up.
- **Plant and defuse channels** with interruption rules (reuse channels).
- **Objective zones:** bomb sites, capture points, extraction, buy zones (reuse areas or zones).
- **Structures with HP:** towers, cores, doors.
- **Flags.**

Each emits events; modes consume them. Radar and HUD markers are data.

### 5.11 Perception, AI and bots

- **Perception service** (engine), built **once** from today's pieces:
  - `src/sim/los.ts` (`lineOfSight`, `soldiersSee`, `clearLine`)
  - `src/sim/bot-senses.ts` (`inBotView`, hearing)
  - `src/sim/dark-sight.ts`, `src/sim/thermal-sight.ts`
  - smoke and its carves; roofs and canopies; weather visibility
  - `src/sim/team-sight.ts` (sightings)

  Its API:
  - `canSee(viewer, target)`
  - `canSeePoint(viewer, x, y, z)`
  - `heardBy(listener, sound)`
  - a per-tick visibility cache

  It is used by bots, team sight, server interest management, the client fog service, pings and audio.
- **Bot memory** separates **seen** (`{id, x, y, at}`) from **heard** (`{x, y, at, kind}`, with uncertainty). Firing requires a recent *sight*; hearing only steers search (fixes A/B1–B5).
- **Brains registry** (`ActorDef.brain` exists):
  - The bot API is `think(view: BotView, memory, queries) → Command`.
  - `BotView` contains only perception-filtered facts.
  - Think rate and CPU budget per bot.
  - Difficulty as data per brain.
  - Packages add objective behaviours (plant, defuse, lane push).
- **Unit AI:** lightweight behaviours (patrol, lane follow, aggro, attack), group pathing with **flow fields**, budgets per tick.
- **Pathfinding:**
  - Reuse buffers with a generation stamp.
  - Use grid buckets for props and stems.
  - Add HPA* for big maps (M16).

### 5.12 Networking

- **Topology:** a dedicated server (headless Bun) or a listen server (the host plays). Single player is a listen server over loopback (D2).
- **Protocol:**
  - Binary, schema-driven, versioned.
  - Message types: `hello` (protocol version, packages + versions, content hash, map hash), `input`, `snapshot`, `events`, `action`, `chat`, `rpc`.
  - Clock sync.
- **Inputs:** sequence-numbered; each packet carries the last 3 commands (redundancy). The server keeps a jitter buffer per client. The missing-command policy is in A/H3.
- **Snapshots:**
  - Sent at 32 Hz (configurable) from the 64 Hz tick.
  - Delta-compressed against the last acknowledged baseline.
  - Quantised (positions to 1 cm, angles to 16 bits).
  - Per-client priority and bandwidth budget.
- **Interest management:**
  - Each client receives entities its player (or team, where the mode shares sight) can perceive, plus always-relevant state (own team, match state).
  - Audible events arrive within hearing range; radar sightings arrive as last-known markers.
  - **Hidden enemies are never sent.**
- **Events:** every sim event is classified as public-visual, public-audible (with reach), team, owner-only or server-only, and replicated by interest.
- **Client:**
  - A **`ClientWorld`** (replicated state plus an event stream) is what every client system, UI and audio module reads. Nothing reads the `Sim`.
  - Remote entities are interpolated (~2 snapshots, ~60–100 ms).
  - The local soldier is **predicted** (movement, aim, stance, weapon timers, cosmetic muzzle effects) and reconciled by re-simulating unacknowledged inputs on top of each authoritative state.
  - Damage and other actors are never predicted.
- **Lag compensation:** the server keeps ~1 s of hitbox history and rewinds to each shot's client view time (capped at 200 ms) for hitscan and melee.
- **Tools:** a net graph (ping, loss, jitter, snapshot rate, bandwidth), a network conditioner (latency, loss, jitter) for tests and dev, and packet capture for tests.

### 5.13 Scripting (server-side)

- **Host:** `ScriptHost` runs on the server (and in single player's local server).
  - One isolate per script, called synchronously at defined points of the tick.
  - CPU budget per tick and per handler; memory limit.
  - A throwing or overrunning script is disabled and reported; the server keeps running.
  - A deterministic environment: seeded RNG and tick time only.
- **API v1** (typed, versioned `.d.ts`):
  - **events:** sim, round and match
  - **hooks:** damage, heal, spawn, death, buy, pickup, chat, command, and pre/post step (the "F8 hook layer")
  - **queries:** players, entities near a point, line of sight, map, rules
  - **actions:** give or take items; set stats or modifiers; apply statuses; damage or heal; teleport; spawn entities, areas or projectiles; set rules; end the round; announce; HUD text and markers; play a sound cue
  - **timers**
  - per-server **key–value storage**
  - **cvars and console commands**
  - **bot brains** (M11)
- **Packaging:** an operator "server package" (manifest, scripts, data content, maps). Data parts are sent to clients (D5).

### 5.14 Maps

- **Map format v2 (JSON):**
  - layers: tiles, heights, materials, covered/roof materials
  - props and lights
  - placements typed by package: spawns, buy zones, bomb sites, lanes, towers, loot, zone centres
  - navigation hints
  - metadata: supported packages and modes, author, size
- The map builder (`src/maps/builder`) emits v2. The ASCII format remains a loader.
- **Validation:**
  - spawns not inside solids
  - every spawn and objective reachable
  - bounds
  - texture limits
- **An in-browser editor** with test-play through the local server (M12).

### 5.15 Rendering at scale

- **Robustness** (M1):
  - fail-closed occlusion
  - probe draws with `getError()`
  - optional programs non-fatal
  - context restore
  - `MAX_TEXTURE_SIZE`-aware level textures
  - a pass-state helper
  - a single texture-unit table
- **Big worlds** (M16): chunked level textures (wall distance, decals, melt) with streaming, LRU caches and incremental uploads.
- **Tile-based GPUs** (Apple Silicon, mobile; track P): move the body pre-passes out of the HDR pass into one scratch atlas.

---

## 6. Milestones

Every WP's tests are part of the WP. Every milestone ends with CI green, the golden master unchanged or re-recorded with justification (§7), and docs updated.

### Phase A — Make the base trustworthy

#### M0 — Rename to Scrim, guardrails and toolchain *(size M; blocks everything)*

**Goal:** the project carries its new name everywhere, and "green" is reproducible and enforced, so every later change is protected.

**Order:** M0.2 (the rename) is done. Merge it first; then M0.1 runs alone, and after it M0.3–M0.15 can run in parallel.

- [ ] **M0.1 Pin the toolchain** (A/K3).
  - Add `packageManager`, `engines.bun` and `.bun-version` with the exact Bun version (D13).
  - Move `typescript` to `devDependencies` at an exact version (7.0.2 installs today), and pin `@types/bun` (it is `"latest"` today).
  - Use one test command everywhere (README and CLAUDE.md disagree today).
- [x] **M0.2 Rename the project from Echo Strike to Scrim** (D15). **Done** in commit `7688837` on branch `claude/brave-mendel-560gb5`, ahead of M0.1. `bun.lock`'s root `name` was edited by hand (Bun 1.3.11 can't write lockfile v2); M0.1 regenerates it with the pinned Bun. Verified: golden master byte-identical, suite unchanged (the same 3 known failures on Bun 1.3.11), and in Chromium the title reads "Scrim", `window.__scrim` is present and settings saved under the old key load and move to the new one. Owner actions below are still open. The original brief follows for reference. One branch, one agent, an announced merge freeze. Re-run the inventory greps first; the counts below are as of `b8c285b`.

  **Inventory of what changes:**

  | What | Where (today) | Change to |
  | --- | --- | --- |
  | Package name | `package.json:2` `"name": "echo-strike"`; `bun.lock` records it | `"scrim"`; regenerate `bun.lock` **with the Bun version pinned in M0.1** |
  | Page title and boot screen | `src/index.html:6` (description meta), `:8` (`<title>`), `:19` (eyebrow text) | "Scrim" (e.g. `<title>Scrim</title>`; description "Scrim — a top-down tactical sandbox and the games built on it.") |
  | Dev server log line | `index.ts:15` ("Echo Strike is running at …") | "Scrim is running at …" |
  | Debug API global | `window.__echo`, about 1,866 occurrences: `src/main.ts:2,24,104`; ~37 in `src/client/`; one each in `src/ui/gpu-readout.ts`, `src/render/renderer.ts`, `tests/ui-gpu-readout.test.ts`, `tools/shot.ts` and `tools/render-sounds.ts`; ~1,773 inside strings in `tools/scenarios/`; 5 doc comments in `src/audio/catalog*.ts`; ~42 in the docs (`README.md`, `PLAN.md`, `docs/`) | `window.__scrim` everywhere. Optionally keep `window.__echo` as a deprecated alias for one milestone, then delete it. |
  | Debug API type | `EchoDebug` (`src/main.ts:24`, `src/client/debug.ts`) | `ScrimDebug` |
  | Saved preferences key | `src/ui/prefs.ts:16` `PREFS_KEY = "echo-strike:settings:v1"`; scenarios writing it: `tools/scenarios/ui-live.ts:262,267` and the check at `tools/scenarios/ui.ts:141` | `"scrim:settings:v1"`, with a **one-time migration**: if the new key is missing and the old one exists, copy it across and delete the old key. Add a unit test so players' saved settings survive the rename. |
  | Temporary and output folders | `/tmp/echo-strike-shots` (`tools/shot.ts:33` and ~9 scenarios); `/tmp/echo-strike-sounds` (`tools/render-sounds.ts:24`); `${tmpdir()}/echo-strike-golden` (`tests/golden/golden.test.ts:41`) | `scrim-shots`, `scrim-sounds`, `scrim-golden` (M0.10 and M0.12 later move these to per-run `mkdtemp`) |
  | Comments naming the project | `src/audio/echoes.ts:9`, `src/audio/engine.ts:6`, `src/client/fade.ts:3` ("Echo Strike adds…") | "Scrim adds…" |
  | Living docs | `README.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/tracks/*.md`, `docs/design/foundation.md` | "Echo Strike" → "Scrim", `__echo` → `__scrim` |
  | Historical docs | `PLAN.md`, `docs/plan-status.md` | Keep the text, and add one header line: "Historical — written when the project was called Echo Strike." |
  | Names introduced by this plan | — | Always the new prefix: `SCRIM_BENCH`, `window.__scrim`, `scrim:` storage keys, `scrim-*` folders |

  **Must NOT change.** In `src/audio/`, "echo" means **acoustic wall echoes**, not the brand. Leave these alone:
  - `src/audio/echoes.ts` (the file name)
  - `EchoTap`, `EchoMap`, `echoTaps`
  - `ECHO_RADIUS`, `ECHO_RAYS`, `ECHO_TAIL`, `ECHO_FAR`, `ECHO_MID`, `ECHO_LEVEL`
  - "echoes" in audio docs and comments

  Also leave the "Sonic Sense" references alone, and never hand-edit the golden-master logs: re-run them, and they must stay byte-identical, since the name appears in no sim output.

  **How:**
  1. Write the rename as a script (e.g. `tools/rename-to-scrim.ts`) with an explicit list of files and patterns, so it can be re-run and reviewed.
  2. Run it, then fix the leftovers by hand.
  3. Delete the script in the same PR, or keep it under `tools/archive/`.

  **Owner actions outside the repository:**
  - Rename the GitHub repository (e.g. `catinrage/echo-strike` → `catinrage/scrim`). GitHub redirects the old URLs, but local clones should update their `origin` remote.
  - Check that "Scrim" is clear to use: trademarks, Steam, the domain, the npm package name, the GitHub organisation.
  - Fix the public spelling (Scrim vs SCRIM) and a short tagline.

  **Done when:**
  - `grep -rniE "echo[ -]?strike|__echo|EchoDebug" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist .` finds only the historical docs (and the deprecated alias, if kept).
  - The golden master is byte-identical.
  - `typecheck`, tests and build pass.
  - The shot harness runs at least the core scenarios through `window.__scrim`.
  - A settings object saved under the old key loads after the rename.
- [ ] **M0.3 Test isolation** (A/K2).
  - Make "every X has a look/definition" completeness tests skip ids starting with `TEST_PREFIX`.
  - Turn module-level test registrations (`AREAS.add(...)` at import time in `tests/sim-bot-kit.test.ts`; seven other files) into a `withTestDefs()` helper that unregisters in teardown. Add `Registry.remove` for test use only, or build per-test registries.
  - Move `TEST_TEAM_DEFS` out of the production `TEAMS` registry (`src/sim/content/index.ts:69`).
  - Make CI run the suite **both** in one process (plain `bun test`) and isolated (`bun run test`), to catch order dependence.
- [ ] **M0.4 CI** (A/K1). Add a GitHub Actions workflow:
  - `oven-sh/setup-bun` (pinned), `bun install --frozen-lockfile`, `bun run typecheck`, `bun run test`, `bun run build`
  - caching
  - required status checks and branch protection on `main` (or a merge queue)
  - a `"check"` script, and an optional pre-push hook that runs it
- [ ] **M0.5 Shaders in CI** (A/K4).
  - A script enumerates `Renderer.programSpecs()` (all programs and `#ifdef` variants) over the existing null-GL proxy and compiles each with `glslangValidator` (GLSL ES 3.00; `apt install glslang-tools`).
  - A Playwright job runs headless Chrome with SwiftShader on `?shaderbench=1` and fails on any program error.
  - Optional: a Windows runner with `--use-angle=d3d11-warp` to cover FXC.
- [ ] **M0.6 Static checks** (A/K17, K18, J1, J2).
  - An **import-cycle test** using `Bun.Transpiler.scanImports` over `src/`. Start with an allowlist of today's cycles, which M2 and M4 burn down.
  - **Layer rules:**
    - `src/sim` imports no client, render, ui or audio code.
    - `render` importing `client` is allowlisted until M4.4.
  - `noUnusedLocals: true` in `tsconfig.json`.
  - A lint test forbidding `Math.random`, `Date` and `performance.now` in sim code.
  - Rebuild the item-id lint (`tests/looks-lint.test.ts`) from `ITEMS.all` instead of the original 8 ids.
  - Make glob-based lints assert a minimum number of files found.
- [ ] **M0.7 Build and serve** (A/K6).
  - `build` runs `tsc --noEmit` first.
  - Emit external sourcemaps (not served publicly).
  - Strip GLSL `//` comments from shader strings at build time (~43 KB).
  - Keep the font licence comment.
  - `start` serves `dist/` with immutable cache headers and pre-compressed (gzip/br) assets, instead of re-bundling `src/index.html`.
- [ ] **M0.8 Dev server hardening** (A/K5).
  - `Bun.serve({ hostname: process.env.HOST ?? "127.0.0.1" })`.
  - Mount `/__bench` only when `SCRIM_BENCH=1`.
  - Set `maxRequestBodySize`; require `Content-Type: application/json` and same-origin `Sec-Fetch-Site`; cap `files` count and size.
  - Unit-test `safeFileName`.
- [ ] **M0.9 No hand-merged registries** (A/K8).
  - `tools/scenarios/index.ts` auto-discovers scenario modules with `Bun.Glob`.
  - Remaining shared lists get one entry per line.
  - A test asserts every exported scenario group is registered.
  - Plan to split `src/sim/events.ts` and `src/audio/cues.ts` per kit (done in M4).
- [ ] **M0.10 Portable shot harness** (A/K7, K16).
  - `CHROME_PATH`, falling back to Playwright's `channel: "chrome"`.
  - An exclusive lockfile so only one browser runs at a time.
  - A per-run `mkdtemp` output directory.
  - `holdUntil` fails instead of logging.
  - A strict first-frame time budget when the GPU isn't shared.
  - Document WSL, Linux and macOS.
  - Start moving string scenarios to typed `page.evaluate(() => window.__scrim!…)`.
- [ ] **M0.11 Agent and contributor docs** (A/K9, K10, K13).
  - Rewrite `CLAUDE.md` as a short index: read this plan, the current milestone, `docs/ARCHITECTURE.md` contracts; the commands; the Bun version; the rules in §7. Make Sonic Sense (the sister project, at a path on the owner's machine) optional via `SONIC_SENSE_DIR`.
  - Add `CONTRIBUTING.md` (setup, prerequisites, golden master, harness).
  - Label `PLAN.md`, `docs/plan-status.md` and finished `ROADMAP.md` phases as historical, "as of b8c285b".
  - Add a **docs-link test**: backticked `src/…` paths and symbols in docs must exist.
- [ ] **M0.12 Golden master policy** (A/K14).
  - `.gitattributes`: `tests/golden/recorded/*.log -diff merge=binary linguist-generated`.
  - Record the platform (Bun version, arch) in the log header.
  - Write failure output to `mkdtemp`.
  - Re-record only in a dedicated commit stating why (§7).
- [ ] **M0.13 Test tiers** (A/K15). Move long soak tests (~45 simulated minutes, 20–120 s timeouts) to `bun run test:soak`, run nightly in CI, and keep short smoke versions in the default suite.
- [ ] **M0.14 Debug API gating** (A/H7). Install `window.__scrim` (the debug API), the shader bench client and boot reporting only in dev builds or with `?debug`, using a build-time define. Keep the harness working on dev builds.
- [ ] **M0.15 Fix `.gitignore` gaps** (A/K19).

**Acceptance:**
- The project is named Scrim everywhere except the historical docs (M0.2's grep), and saved settings survived the rename.
- CI is required and green on `main`.
- `bun test` (single process) and `bun run test` both pass.
- Every shader and variant compiles in CI.
- The cycle and layer checks run (with allowlists).
- The dev server binds to localhost by default.
- The docs-link test passes.
- The production build has no `window.__scrim`.

#### M1 — Known-defect burn-down *(size L; parallel tracks; after M0)*

**Goal:** fix the confirmed high and medium defects that don't need architecture changes, each with a regression test. Details are in Appendix A.

- [ ] **M1.a Sim gameplay:**
  - A1 run-over every tick
  - A2 drone bomb over roofs (then unify roofs in M2.5)
  - A3 vehicles and drones moving during a freeze (also H8)
  - A4 grenades through hulls
  - A5 minimal round reset (leave seats on respawn; honour `roundScoped` in `nextMatch`)
  - A6 respawn delay bypass
  - A10 NaN damage guard
  - A12 drone falls through roofs
  - A13 exit fallbacks
  - A14 hulls ignore non-soldier bodies
  - A17 semi-auto rpm
  - A19 belt eviction
  - A20 melee `press` and reload
  - A22 LOS asymmetry
  - A23 shared default rules
  - A24 status-phase iteration
  - B4 dry chainsaw
  - B6 gear toggles mid-fight
- [ ] **M1.b Visual:**
  - D1 corpse frozen mid-fall
  - D2 vehicle spring explosion
  - D4 set-down pop
  - D5 phantom grenade
  - D6 hand reach (add a reach test per look)
  - D7 reload keys per sim stage
  - D8 falls vs hulls
  - D9 `pow(negative)` and a NaN guard before bloom
  - D10 trail spawning
  - D11 hits before the tracer
  - D13 afterimage on resize
  - D14 HDR clear
  - D15 time wrap
  - D16 column-blast shake
  - D17 drone-feed HUD overlap
  - D18 seeded randomness in client systems
  - D20 A/B tools
- [ ] **M1.c Renderer robustness:**
  - E1 probe draws and `getError()`; **fail-closed occlusion**
  - E2 optional programs non-fatal
  - E3 no blocking pre-warm without `KHR_parallel_shader_compile`
  - E4 WebGL context restore
  - E11 renderer teardown (`Renderer.dispose()`, owned quad buffers, a bounded body scratch), which E4 needs
  - E9 `MAX_TEXTURE_SIZE`
  - E10 texture-unit table
  - E12 portal blank texture
  - E6 a pass-state helper (start)
- [ ] **M1.d Budgets and audio:**
  - F1 particle budgets
  - F2 timed-light cap
  - F5 minigun body-hit cues
  - G1 audio while paused or hidden
  - G7 interrupted audio context
  - G8 tinnitus volume
- [ ] **M1.e Input and UI:**
  - G2 gamepad disconnect
  - G4 URL options
  - G6 trackpad wheel
  - G9 team colour escaping
  - G10 long names
- [ ] **M1.f Error isolation** (G3). In production, wrap each client system's `update`/`draw` and each entity renderer so a throw disables that system and reports it once. Keep sim and core-renderer errors fatal. Add global `error` and `unhandledrejection` hooks. Queue DOM-initiated sim actions into the frame (the full fix is in M3.1).
- [ ] **M1.g Test fixtures** (K12, K20):
  - a fake `AudioContext` (counts nodes; records param targets)
  - particle pools with budget < capacity
  - night and thermal fog tests
  - happy-dom (optional) for view tests

**Acceptance:**
- Every listed defect has a failing-then-passing regression test.
- Appendix A statuses are updated.
- No new runtime import cycles.

#### M2 — One rule, one implementation *(size L; after M0; parallel to M1 and M3)*

**Goal:** remove the duplicated rules that caused the leaks and inconsistencies.

- [ ] **M2.1 Perception service** (`src/sim/perception/`, moving to `src/engine/perception/` in M4).
  - API: `canSee(viewer, target)`, `canSeePoint(viewer, x, y, z)`, `seenBy(team, target)`, and a per-tick visibility cache (soldier × soldier, computed once per tick).
  - Built from the pieces listed in §5.11.
  - Includes every current rule: eye-to-eye 2.5D line, smoke with carves, dark sight and gloom, `lit`, thermal and night vision, roofs and canopies, weather visibility, the bot screen window.
  - Port team sight and bots onto it.
  - Fix C12: cap the sim's live smoke holes at the GPU budget (32), or raise the budget.
- [ ] **M2.2 Hearing service** `heardBy(listener, sound)`.
  - One table of sound reaches: today's `CUE_INFO`/`hearingRange` in `src/audio/`, the bots' `SENSES`, and the pings' `PING_REACH`.
  - Applies deafness (`statusMod(…, "hearing")` → a stat in M5), weather `stepHearing`, walls (a blocked share) and silenced reach.
  - Used by bots, sound pings (fixes C4) and audio levels (fixes C11, the tripwire hum).
- [ ] **M2.3 Bot memory: seen vs heard** (fixes B1, B2, B3, B5).
  - Suppression, pre-aim and launcher choice read **seen** facts only.
  - Being hit gives a direction, not a position, unless the shot was audible.
  - Bots shoot at drones only when seen.
  - Searches time out.
- [ ] **M2.4 Client fog service** `ctx.fog`.
  - API: `shown(owner, team, x, y, z, soldierId?)`, `soldierShown(s)` (alive, not inside a hull, seen, dark rule), and an explicit **spill policy** table for what may show while hidden (explosion light, flashlights, fires).
  - Migrate the ~17 hand-rolled predicates (`FxEnv.hides`, `seenByEye` in `src/client/renderers/fog.ts`, and local `hidden`/`seen`/`visible` in flares, projectiles, portal-effects, beams, taser, shields, spawn-guard, melee-fx, soldiers, status-fx, vehicle-fx, mortar, deployables, thermal, props).
  - Every output channel goes through it: particles, decals, heat stamps, lights, wires, pings.
  - Add a **lint test** that systems never call `ctx.visibility` directly.
  - Fixes C1, C2, C3, C5, C6, C7, C8, C9 and C10; unifies the UI's name tags, radar and take-control picker.
- [ ] **M2.5 One roof query** in `src/sim/roofs.ts`, used by the sweep, the bounce motion and the drone fall (J9; completes A2 and A12).
- [ ] **M2.6 One movement helper** `moveBody(ctx, body, dx, dy, opts)`: tiles, props, footprints and hull boxes; it reports pushes and trims velocity. Used by soldiers, held (stunned) soldiers, separation and drops (fixes A7, A11).
- [ ] **M2.7 Inventory invariants and per-item timers:**
  - `removeItem(ctx, s, uid)`: fixes hand, picks and last hand; cancels reload and channel; raises the paired or best item.
  - `restock(item, …)` with clamping.
  - `spendRound(rules, item, n)`.
  - Per-item `readyAt`, and `sinceRound`, separate from melee swings.
  - Fixes A8, A15, A16, A18 and A21.
  - Remove the duplicated helpers (J8): the 5× "action of kind K on Fire, else Alt", 2× `penetrationOf`, 4× muzzle pull-in, 5× `edge()`, 3× burst clock, 3 refill rules.
- [ ] **M2.8 Lifecycle:**
  - An exhaustive `resetForSpawn(s)`.
  - An `onOwnerGone` kind hook (fixes A9: portals and satchels).
  - Client caches keyed by entity id clear on **both** `entityEnd` and `reset` (fixes D12), with a test helper that checks it.
- [ ] **M2.9 Camera arbitration.** View systems submit per-frame camera requests; `Game` resolves them by priority. `applySettings` sets targets only (fixes D3 and the "last writer wins" between `lookout.ts`, `seats.ts`, `vehicle-view.ts` and `drone-view.ts`).
- [ ] **M2.10 Session transitions.** One client "session reset / local changed" hook for load → play, restart, take control and map change; `controls.reset()`; the local id is remapped before listeners run (fixes G5).

**Acceptance:**
- Fog-leak tests pass: night, thermal, vehicles, drones, taser, hull passengers, respawn and restart.
- Bot fairness tests pass: a heard-only enemy is never fired at; a hit from 40 m doesn't reveal the shooter's position.
- The lint for direct visibility calls passes.
- The duplicate helpers are removed.

### Phase B — Become a base

#### M3 — Pure sim inputs, state and replays *(size L; after M0; parallel to M1 and M2)*

**Goal:** the sim depends only on tick-stamped inputs, and is snapshot- and replay-ready.

- [ ] **M3.1 `SimInput` per tick:** `{ commands: Map<id, Command>, actions: SimAction[] }`.
  - The `SimAction` union covers today's direct mutations: `setRules` (validated and clamped), `setWeatherTarget`, `setTimeOfDay`, `give`, `refill`, `spawnVehicle`, `removeVehicles`, `addSoldier`, `removeSoldier`, `takeControl`, `setSkin`, `reset`, `teleport` (debug), and later `buy`, `chat`, `vote`, `admin`.
  - Actions apply at the start of `step()` and are logged in `Sim.log`.
  - The public `rules` setter is removed.
  - The UI dispatches actions instead of calling the sim (today `src/ui/give-picker.ts`, `vehicles-picker.ts`, `roster.ts` and `game-ui.ts` call it directly).
- [ ] **M3.2 Weather and time of day become sim state** (part of H2; M3.1–M3.4 together fix it).
  - Today the client eases wind, visibility, `stepHearing`, rain and wet with the **frame** dt and pushes them into `sim.rules` every rendered frame (`src/client/game.ts:148-168,475-477,515-519`), so the sim differs at 60 vs 144 fps.
  - Move the easing into the sim, per tick, toward a target set by an action.
  - `dark`, `gloom` and `botFlashlights` are derived in the sim.
  - The client only presents.
- [ ] **M3.3 Bot view size** becomes a mode or server rule (`rules.botView`), not the local player's camera setting (today zooming out makes every bot see farther).
- [ ] **M3.4 Read-only sim for client systems:** `ClientContext.world: ReadonlyWorldView` (state + queries) and `ctx.dispatch(action)`. Type-level: systems no longer receive a mutable `Sim`. This is the stepping stone to M7's `ClientWorld`.
- [ ] **M3.5 Missing-command policy** (fixes H3). For human soldiers, a tick without a command repeats the last command's *held* buttons, without impulses (slot, item, edges), and never synthesises a release. Document it on `CommandSet` and test it.
- [ ] **M3.6 Canonical hashing and snapshots** (fixes H4).
  - `Hasher` maps `-0` to `0`, every NaN to one pattern, and array holes to null.
  - Add `Sim.snapshot()` and `Sim.loadState(snapshot)`.
  - Round-trip test over all golden scripts at several ticks.
- [ ] **M3.7 Event dispatch after the step** (fixes H5). Buffer events during `step()`; internal consumers (hearing, spawn guard) run first, in order; external listeners run after the step, each isolated.
- [ ] **M3.8 RNG streams** (fixes H6). Separate gameplay, bot and cosmetic streams (e.g. the weapon spin in `drops.ts:174`, the fling side in `death.ts:104`), so extra cosmetic draws don't shift bot decisions.
- [ ] **M3.9 Finite guards** (completes A10). Reject non-finite values in `applyDamage`, `heal` and every action; clamp positions to the map in collision loops; `assertFinite(state)` after each step in debug and server builds.
- [ ] **M3.10 Replays.**
  - A replay file holds `{ engine version, content hash, packages, map, mode, seed, inputs per tick }`.
  - `?replay=<file>` plays one back with full presentation.
  - A test checks that replays reproduce the state hashes.
- [ ] **M3.11 Determinism scope (D7).**
  - Document it.
  - Optional: route sim maths through `src/engine/sim/smath.ts` (`hypot = Math.sqrt(x*x+y*y)`, correctly rounded) to reduce cross-engine drift for better client prediction.
  - Add a CI job that runs the golden master under Node (V8) as an *informational* drift report.
- [ ] **M3.12 Rules vs preferences** (fixes G11). Fog of war, sound pings and friendly fire are match rules (sim/server-owned), not client preferences in localStorage (`src/ui/prefs.ts`).

**Acceptance:**
- Two runs at 60 fps and 144 fps produce identical state hashes.
- A recorded session replays bit-exact.
- All sandbox and UI mutations go through `SimAction`s.
- Client systems compile against read-only types.

#### M4 — Content sets and the package architecture *(size XL; after M0 and M3)*

**Goal:** a game is a package; the engine is game-agnostic.

- [ ] **M4.1 Content sets (D8).**
  - `createContentSet(packages)`; `ctx.content` in the sim; a codemod replaces global registry imports in sim code.
  - The client's look registries are part of the set.
  - Tests build small sets.
  - Global singletons are deleted.
- [ ] **M4.2 `validateContent`** (fixes J7, J11):
  - cross references
  - numeric relations
  - presentation completeness for **every** kind (items, vehicles, drones, mines, emplacements, areas, projectiles), with a single missing-look policy: none silently invisible, none throwing every frame
  - atlas field widths
  - code constants that name content ids (`"melee"`, `"explosive"`, `"fire"`, `"dazed"`, `"mending"`) resolve at load
- [ ] **M4.3 `GamePackage` manifest and loader** (§5.2). Match creation from `{ packages, mode, map, options }`; URL `?game=`; a server config (later).
- [ ] **M4.4 The restructure (D9)** — one scripted move with a short merge freeze.
  - Move to `src/engine`, `src/kits` and `src/games` with path aliases and a codemod.
  - Turn on the layer lint.
  - Fix render → client imports (J2): `src/render/renderer.ts:28` imports `MATERIALS` and `MODELS` from `client/looks`; GLSL modules import constants from `client/smoke-flood`, `client/weather-cover`, `client/smoke-light`, `client/smoke-veil` and `client/looks/drone/models`. Move the shared constants into render-owned or shared modules, and pass models and materials at level setup.
  - The golden master must stay byte-identical across the move.
- [ ] **M4.5 Break the import cycles** (fixes J1).
  - Today there is a 42-file runtime cycle through the sim, e.g. `state.ts → teams/modes.ts → teams/mode-dm.ts → respawn.ts → state.ts`, `death.ts → teams/modes.ts → teams/mode-sandbox.ts → death.ts`, and `los.ts → smoke-carve.ts → projectiles/blast-reach.ts → los.ts`.
  - There is also one through the client and UI: `client/game.ts → systems/index.ts → registry-ui.ts → hud.ts → ui/game-ui.ts → sandbox-panel.ts → roster.ts → client/game.ts`.
  - Make `state.ts` and the type modules leaves, and move the wiring out.
  - Empty the cycle allowlist.
- [ ] **M4.6 Per-package client composition.**
  - Client systems come from the enabled packages, not a global `SYSTEM_FACTORIES`.
  - The HUD is composed from widgets declared by the mode (`MODE_HUDS` is the seed).
  - The input map comes from the package (§5.5).
  - Split `src/sim/events.ts` and `src/audio/cues.ts` per kit (fixes hand-merge churn).
- [ ] **M4.7 Model atlas v2** (fixes J6).
  - Today materials use 64 of 64 slots (a 6-bit field; the next material throws at boot), `ANIM` uses 15 of 16 codes (a 17th silently lands in the DETAIL bits), and the drone model uses 60 of 64 parts.
  - Widen the encoding (a second texel or 16-bit fields).
  - Assert field widths.
  - Move showcase (`show-*`) models out of the production atlas into a scenario-only list.
  - Keep an append-only order per content set.
- [ ] **M4.8 Migrate today's game into packages:**
  - `core-soldier` (actor, base kit)
  - `arsenal-cs2`
  - `gadgets` (laser, portal gun, taser, flamethrower, shield)
  - `explosives`, `equipment`, `emplacements`, `drone`, `vehicles`
  - `sandbox` (mode + panel), `deathmatch` (TDM, DM)

  The golden master is byte-identical.
- [ ] **M4.9 Decompose `Game`** (fixes J4):
  - `SimDriver` (local or remote, swappable)
  - `LocalControl` (input → commands, aim modes)
  - `Session` (local/home ids, restart, take control)
  - `FrameLoop`
  - `RulesSync`, which becomes an action emitter

  Move the module singletons (`client/air-aim.ts`, `barrels.ts`, `shown-punch.ts`, `debug-ext.ts`) onto the context. Give `Game` and `Input` a real `dispose()`.
- [ ] **M4.10 Single sources of truth** (fixes J10, D19):
  - reload stage fractions (rig vs sim)
  - pump and bolt timings vs `cycleDelay`
  - the portal size (renderer vs content)
  - the prop heights used by the sim vs the prop shaders

  One source each, plus a test.
- [ ] **M4.11 Remove legacy and test-only code from `src`** (J12): `WEAPON_GEOMETRY` (tests only), `LEGACY_MODELS` (reachable only through `useModel`), `src/sim/smoke-clouds.ts` (imported only by tests). Split `src/client/looks/types.ts` (681 lines).

**Acceptance:**
- The current game runs as packages with a byte-identical golden master.
- A test builds a match with a **minimal** package set (no arsenal, no vehicles) and runs it.
- No runtime import cycles.
- Layer rules enforced in CI.
- `validateContent` runs at load and in tests.

#### M5 — Gameplay kits *(size XL; after M4)*

**Goal:** the building blocks that Strike, Heist, Lanes and battle royale need, each proven by a small test package.

- [ ] **M5.1 Actors and components** (§5.4); hooks typed on `Actor`; an actor without hands works (a test package with unarmed actors).
- [ ] **M5.2 Input action sets** (§5.5), `Command.target`, and a rebinding UI.
- [ ] **M5.3 Stats and modifiers** (§5.6); port `statusMod` uses.
- [ ] **M5.4 Abilities** (§5.7): an ability bar widget; bot hints.
- [ ] **M5.5 Economy and shop** (§5.8): a shop widget; `buy`/`sell` actions.
- [ ] **M5.6 Rounds and phases** (§5.9), building on `src/sim/teams/match.ts`; spectating; round history; completes A5.
- [ ] **M5.7 Objectives** (§5.10): carried items, plant/defuse channels, zones, structures, flags; radar and HUD markers as data.
- [ ] **M5.8 Units** (§5.4, §5.11): the `unit` entity kind, behaviours, flow-field group pathing.
  - Reuse A* buffers and cache static obstacles in grids. Fixes F8: today `findPath` allocates three map-sized typed arrays per call, and hazard replans happen every tick.
- [ ] **M5.9 Bot framework** (§5.11): a brains registry; `BotView`; think rate; CPU budget; the built-in soldier bot ported; difficulty as data.

**Acceptance:**
- Each kit has unit tests and a test package exercising it.
- The existing packages are unchanged (golden master).
- Perf budgets are met: 32 bots ≤ 1 ms per tick average on Dust Valley (measured today: 0.77 ms average, 9.4 ms worst).

#### M6 — Strike: the reference game *(size L; after M5 and M2; single player first)*

**Goal:** a complete Counter-Strike-style bomb defusal, played 5v5 against bots.

- [ ] **M6.1 Rules (data; tune later):**
  - Attackers (raiders) vs defenders (task force).
  - 24 rounds, first to 13; halftime swap; optional overtime.
  - Freeze/buy 15 s; round 1:55; bomb fuse 40 s; plant 3.2 s; defuse 10 s (5 s with a kit); round end 5 s.
- [ ] **M6.2 Economy:**
  - Start $800, cap $16,000.
  - Kill rewards by weapon class (start from CS2's values; e.g. $300 default, SMG $600, shotgun $900, AWP $100, knife $1,500).
  - Round win $3,250 (elimination or time) / $3,500 (bomb exploded or defused).
  - Loss bonus ladder $1,400 → $3,400.
  - Plant bonus for attackers.

  These are initial values; verify them against current CS2 and keep them as data.
- [ ] **M6.3 Buy menu:**
  - Buy zones and buy time; categories; grenade limits.
  - Kevlar, kevlar + helmet (the helmet reduces the centre-hit multiplier, since the game's "headshot" is a centre hit), defuse kit.
  - Refunds within buy time.
  - Gamepad support.
- [ ] **M6.4 The bomb:**
  - Carried by one attacker; dropped on death; picked up.
  - Plants only in sites.
  - Beeps that speed up; a defuse channel that is interrupted by moving or being hit; detonation as a big blast.
  - Radar and HUD markers.
- [ ] **M6.5 Map "Dust Strike":** two sites, spawns and buy zones, built with the map builder (or Dust Yard adapted). Placements typed by the package.
- [ ] **M6.6 Strike bots:**
  - buying logic (eco, force, full)
  - roles (entry, support, lurker)
  - plant, defuse, retake, rotate, save
  - default and rush timings
  - per difficulty
- [ ] **M6.7 HUD:** money, the buy menu, the round timer, bomb state, alive counts, a scoreboard with money and K/A/D, round history, MVP, spectate UI.
- [ ] **M6.8 Practice mode** (sandbox tools allowed) vs competitive (no Give, no panel).

**Acceptance:**
- A full 5v5 bot match plays to completion.
- A soak of 50 matches has no stuck bots and no invariant violations (money ≥ 0, one bomb, round state consistent).
- Shot-harness stills of buy, plant, defuse and round end.
- A balance note in the package README.

### Phase C — Multiplayer

#### M7 — Client/server split, in-process *(size XL; after M2, M3, M4)*

**Goal:** single player runs as a local server plus client over loopback. No client code reads the `Sim`.

- [ ] **M7.1 Replication model:** per-kind net schemas (fields, quantisation, priority); per-client snapshots filtered by interest (the M2.1 perception service); classification of every sim event (§5.12).
- [ ] **M7.2 `ClientWorld`:** replicated state plus an event stream, with interpolation. A compatibility adapter exposes the read API systems use today, so migration can be mechanical.
- [ ] **M7.3 Port the client systems, UI, audio and debug API to `ClientWorld`,** one system at a time. Lint: nothing in `client`, `ui` or `audio` imports the mutable `Sim`.
- [ ] **M7.4 Loopback transport,** with an optional artificial latency, loss and jitter conditioner.
- [ ] **M7.5 Fog of war from replication:** hidden enemies simply don't exist on the client. The client fog service handles only dimming and drawing rules for what was replicated.
- [ ] **M7.6 Tracer and hit timing** (`src/client/tracer.ts`) works from replicated events stamped with server ticks.
- [ ] **M7.7 Who-sees-what tests:** for scripted scenarios, assert that a client never receives an entity or event its player couldn't perceive.

**Acceptance:**
- Every package plays in single player exclusively through the loopback path, with identical gameplay (the server-side golden master is unchanged).
- The lints pass.
- The who-sees-what tests pass.

#### M8 — Networked play *(size XL; after M7)*

- [ ] **M8.1** `Transport` interface; WebSocket implementation (Bun server, browser client).
- [ ] **M8.2** Binary codec (schema-driven, versioned); handshake (protocol version, packages, content and map hashes); clock sync.
- [ ] **M8.3** Inputs with sequence numbers and redundancy (last 3); a server jitter buffer; the M3.5 missing-command policy.
- [ ] **M8.4** Snapshots: delta compression vs the acked baseline, quantisation, priority and bandwidth budget.
- [ ] **M8.5** Client interpolation buffer; extrapolation limits; snapshot-loss handling.
- [ ] **M8.6** Local prediction and reconciliation:
  - Predict the local soldier's movement, aim, stance and item timers, and cosmetic muzzle effects.
  - Re-simulate unacknowledged inputs on each authoritative state.
  - Smooth corrections.
  - Never predict damage.
- [ ] **M8.7** Lag compensation for hitscan and melee: a ~1 s hitbox history; rewind to the client's view time (cap 200 ms); tests with simulated latency.
- [ ] **M8.8** Reconnect; late join; spectators; disconnect handling (bots take over or remove, per mode; owner-gone hooks).
- [ ] **M8.9** A net graph and the network conditioner; headless "bot clients" for load tests.
- [ ] **M8.10** Evaluate unreliable datagrams (WebTransport or WebRTC) under 1–5% loss; decide (D6).

**Acceptance:**
- Strike 5v5 (humans plus headless clients) over a simulated 100 ms / 2% loss / 20 ms jitter link: smooth movement, hits register where aimed (lag-compensation tests), downstream ≤ 64 kbit/s per client.
- Packet-inspection tests show no hidden enemy data.

#### M9 — Dedicated server and hosting *(size L; after M8)*

- [ ] **M9.1** `server/main.ts`: headless (no DOM or WebGL); loads packages; config file (name, port, password, max players, packages, map rotation, mode options, cvars).
- [ ] **M9.2** RCON and admin console: kick, ban, change map, cvars, pause; logs and metrics (tick time, players, bandwidth).
- [ ] **M9.3** Chat and team chat; vote kick and vote map; reserved slots (optional).
- [ ] **M9.4** Server browser: direct connect URL; LAN discovery (optional); a simple master list service (optional).
- [ ] **M9.5** A Docker image, `bunx`-able entry, and a "Host your own server" guide.
- [ ] **M9.6** Hardening (track S):
  - rate limits and message size limits
  - validation everywhere (`sanitizeCommand` exists; extend it to actions)
  - origin checks for browser clients
  - no debug API
  - protocol fuzz tests

**Acceptance:** an operator runs the server from the guide, and players connect from a browser by address, with password, rotation and admin commands working.

### Phase D — Extensibility

#### M10 — Scripting runtime and server script API v1 *(size L; after M4, M5, M3)*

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

#### M11 — Bot scripting API *(size M; after M10 and M2)*

- [ ] **M11.1** `registerBrain(id, { think(view: BotView, memory): Command })`, where `BotView` is perception-filtered. Helpers: paths, cover finder, line of sight to a point, objectives. Think rate and CPU budget per bot.
- [ ] **M11.2** Port the built-in soldier bot (or most of it) onto the API, to prove it is sufficient.
- [ ] **M11.3** Script brains through the M10 runtime, with the same isolation and budgets.
- [ ] **M11.4** Tools: a bot debug overlay (what it sees and hears, its path and intent); a headless bot-vs-bot arena runner with stats.

**Acceptance:** a sample custom brain plays Strike; the fairness tests (M2) pass for script brains too.

#### M12 — Map format v2 and editor *(size L; after M4)*

- [ ] **M12.1** JSON map schema v2 (§5.14), with versioning and migrations. The builder emits v2. Convert dust-yard, dust-valley and test-yard.
- [ ] **M12.2** Validation in CI for every map: spawns, reachability, objectives, bounds, texture limits.
- [ ] **M12.3** In-browser editor (`?editor`):
  - paint tiles, heights and materials
  - place props, lights and placements (a palette per package)
  - undo and redo
  - test-play through the local server
  - save and load files
  - export into a server package
- [ ] **M12.4** Navigation hints and bot waypoints; minimap generation.

**Acceptance:** "Dust Strike" (M6) can be edited and re-validated in the editor, and every map passes validation in CI.

#### M13 — Content packs and distribution *(size M; after M4, M8, M12)*

- [ ] **M13.1** Server packages send their data (definitions, maps, data-defined looks, sound recipes, HUD layouts) after the handshake. The client caches by content hash and enforces size limits.
- [ ] **M13.2** The client validates received data against schemas, and rejects anything that isn't plain data (D5).
- [ ] **M13.3** Make every presentation type expressible as data: parametric models (already data), materials, icons (sanitised SVG or parametric), sound recipes, VFX styles (the fire, flash, tracer and casing styles are data today), HUD widgets (declarative).

**Acceptance:** a custom weapon defined only in a server package (data plus a server script for special behaviour) looks, sounds and works on an unmodified client.

### Phase E — More games

#### M14 — Heist: the no-weapon game *(size L; after M5 and M2; co-op after M8)*

**Concept:** 1–4 thieves with **no weapons** against guard bots, at night. Light, darkness and noise are the mechanics.

- [ ] **M14.1 Thief actor:** no hands for guns. Tools:
  - lockpick (a channel)
  - noise maker (a throwable that emits a sound event)
  - light switches (map-interactive lamps)
  - smoke
  - flashlight on or off
- [ ] **M14.2 Guards:**
  - a brain on the M5.9 framework; patrol routes from the map
  - a detection meter from perception (partial visibility over time)
  - investigate sounds
  - alarm phase (converge, search)
  - flashlights
- [ ] **M14.3 Objectives:** safes and loot; extraction; fail if caught or the alarm runs out; a score (time, stealth).
- [ ] **M14.4 Map:** a night compound with lamps, switches, doors, cameras (optional).
- [ ] **M14.5 HUD:** the detection meter, noise rings (sound made visible), objectives.

**Acceptance:**
- A single-player level is playable start to finish.
- Guards never act on information they couldn't perceive (perception tests).
- Co-op works over the network once M8 is done.

#### M15 — Lanes: the top-down shooter-MOBA prototype *(size XL; after M5 and M8; gated)*

- [ ] **M15.1 3v3 prototype map:** 2 lanes plus a jungle camp; towers (structures that target with priority rules); a core.
- [ ] **M15.2 Creep waves:** units on the M5.8 framework, every 30 s, lane-following, aggro rules.
- [ ] **M15.3 Heroes:** 4 heroes, each with a weapon plus 3 abilities and an ultimate (M5.4). Stats (M5.3); levels 1–12; XP.
- [ ] **M15.4 Gold:** last hits and passive income; a shop with 6 item slots (M5.5); respawn timers that scale with level.
- [ ] **M15.5** Hero bots, a minimap, fog per team.
- [ ] **M15.6 Performance:** 6 heroes, 60 creeps and 8 towers at 64 Hz in ≤ 4 ms per tick on the server.
- [ ] **M15.7 Gate:** a playtest report, then a go/no-go decision on a full MOBA (5v5, 3 lanes, 10+ heroes), recorded in §4.

**Acceptance:** the prototype is playable against bots, the perf budget is met, and the decision is recorded.

#### M16 — Big worlds *(size XL; after M4; needed for battle royale)*

- [ ] **M16.1** A chunked tile world (e.g. 64 × 64 m chunks) with a 1–2 km target size. Sim spatial structures sized for it.
- [ ] **M16.2** Chunked level textures (heights, wall distance, decals, melt) with streaming and an LRU cache. Respect `MAX_TEXTURE_SIZE`. Incremental uploads for changed tiles (fixes E8).
- [ ] **M16.3** Hierarchical pathfinding (HPA*); flow fields for groups; LOS and line queries that are cheap on big maps.
- [ ] **M16.4** Renderer chunk culling; minimap generation; memory budgets.
- [ ] **M16.5** `changeTile` bumps `map.version` only on shape changes, not hp-only changes, to avoid re-flooding every area (part of E8). Breakable walls become possible.

**Acceptance:**
- A 1 × 1 km test map runs 64 bots at 64 Hz within the server budget (≤ 8 ms per tick).
- Client frame time is no worse than on Dust Valley.
- Memory stays within budget.

#### M17 — Battle royale *(size XL; after M16, M9, M5)*

- [ ] **M17.1** 64 players (then 100), solo and squads (teams of 1–4 with relations); bots to fill.
- [ ] **M17.2** Insertion: a plane path with a drop, or a vehicle start.
- [ ] **M17.3** Loot: weighted tables on item spawns; backpack and armour tiers (stats); inventory weight (it exists).
- [ ] **M17.4** A shrinking zone (the `zone` area kind exists in `src/sim/content/areas.ts`) with a schedule and damage; zone UI.
- [ ] **M17.5** Vehicles (they exist); a death cam and spectating; results screen.
- [ ] **M17.6** Interest management at scale; server tick and bot think budgets.

**Acceptance:** a 64-player match (bots plus a few humans) completes on a dedicated server within the tick and bandwidth budgets.

### Cross-cutting tracks

#### P — Performance and platform coverage *(ongoing, from M0)*

- [ ] **P.1** Budgets as tests:
  - sim ms per tick per scenario
  - allocations per frame (a test that counts allocations in the rig, the frame builder and systems; today's claims are only half-tested)
  - shader compile cost (exists)
  - frame time in the harness
- [ ] **P.2** Browser coverage:
  - Firefox (no `KHR_parallel_shader_compile`; see E3)
  - Safari/WebKit
  - Chrome on Windows (FXC)
  - integrated GPUs
- [ ] **P.3** Tile-based GPUs (E5): move the body pre-passes before `drawWorld` into one shelf-packed scratch atlas.
- [ ] **P.4** The known perf items:
  - F3 bounce-motion prop scans
  - F4 overlay canvases
  - F6 echo delay nodes
  - F7 particle list quotas
  - F9 audio params per frame
  - F10 weather and ambience beds
  - F11 radar redraw
  - F12 forced layout
  - F13 per-frame garbage
  - F14 time-budgeted catch-up
  - E7 synchronous framebuffer checks
  - E11 teardown and scratch growth
  - J5 a pass list with declared inputs and outputs in `src/render/renderer.ts`

#### S — Security *(ongoing)*

- [ ] **S.1** Debug API gating (M0.14); dev server hardening (M0.8).
- [ ] **S.2** Server-side validation of every input and action; rate limits; size limits; fuzzing the protocol and codecs.
- [ ] **S.3** No hidden information on clients (M7.7); fog and pings are rules, not preferences (M3.12).
- [ ] **S.4** Escape or validate everything put into HTML (G9). Prefer `textContent` and DOM builders over `innerHTML` strings for anything that may come from servers or players (names, team colours, chat).
- [ ] **S.5** Validation of data received by clients (M13.2).

---

## 7. Working agreements and definition of done

**Branching and merging**
- One work package per branch (`wp/<milestone>-<slug>`).
- PR into `main`; the CI check is required.
- Merge or rebase `main` at least daily.
- During the M4.4 restructure, a short announced merge freeze.

**No hand-merged shared lists.** Registries, scenarios, systems and cues are auto-discovered or split per kit/package. One entry per line wherever a list remains.

**Ownership.** A directory-ownership map (`docs/OWNERS.md`, CODEOWNERS-style) for parallel agents. Don't edit another active WP's files without coordinating.

**Tests**
- Every bug fix gets a failing-then-passing regression test.
- Every new rule gets unit tests.
- Every kit gets a test package.
- Every game package gets smoke scenarios and a soak.
- Test behaviour, not source text: don't `toContain` source code or GLSL. Use a recording fake GL, compiled shaders and state assertions.

**Golden master**
- Never re-record inside a feature commit.
- Re-record only in a dedicated commit whose message says which scripts changed and why.
- Logs are binary-merged.

**Determinism**
- Sim, kit and script code never use `Math.random`, `Date` or `performance.now`.
- Use the RNG streams and tick time.
- Lint-enforced.

**Performance:** respect the budgets in §8, enforced by tests where possible.

**Docs**
- Each package and kit has a short `README.md` next to its code (what it is, its contracts, how to extend it).
- `docs/ARCHITECTURE.md` stays a short index of contracts.
- This plan's checkboxes and status table stay current.
- No changelog prose in shared docs; PR descriptions are the changelog.

**Definition of done** (every WP):
1. Code, tests, `bun run check` (typecheck + tests + build) and CI are green.
2. The golden master is unchanged, or re-recorded per the rule above.
3. No new import cycles or layer violations.
4. Visual changes come with updated or added shot-harness scenarios or stills.
5. Docs are updated next to the code; this plan is ticked; Appendix A statuses are updated.
6. Perf budgets hold.

---

## 8. Budgets and targets (initial; refine with measurements)

| Area | Target |
| --- | --- |
| Client frame | 60 fps at 1080p on a mid-range GPU (adaptive resolution allowed); JS ≤ 4 ms per frame; ≤ 50 KB garbage per frame |
| Shader builds | Cold first frame on Chrome/Windows (FXC) ≤ 30 s; no single program > 5 s; no blocking builds during play |
| Sim (server), 64 Hz | Strike 5v5: ≤ 2 ms per tick. Lanes (6 heroes, 60 creeps): ≤ 4 ms. Battle royale (64 players): ≤ 8 ms. Budget is 15.6 ms. |
| Bots | ≤ 0.05 ms per bot per tick average; worst tick ≤ 5 ms with 32 bots |
| Network | Strike: ≤ 64 kbit/s down per client at 32 Hz snapshots. Battle royale: ≤ 128 kbit/s. Input up ≤ 16 kbit/s. |
| Latency | Playable at 150 ms RTT with 2% loss: lag compensation capped at 200 ms; interpolation 60–100 ms |
| Memory | Client GPU ≤ 1 GB on big maps (chunk streaming); no unbounded growth over a 2 h session |

---

## 9. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| **Platform before game:** building generality nobody uses | Strike is the reference game (M6). Generalise only when a second or third package needs it (the rule of three). Kits come with test packages. |
| **Netcode complexity and regressions** | Loopback first (M7), so single player exercises the network path. A network conditioner in tests. Replays (M3.10). Who-sees-what tests. |
| **The restructure disrupts parallel agents** | One scripted move (M4.4) with a freeze; path aliases; the layer lint |
| **Script sandbox performance or security** | A spike first (M10.1). Scripts run on the server only; clients get data only (D5). Budgets and isolation. |
| **Scale (MOBA creeps, battle-royale players)** | Units on flow fields; perf budgets in CI; big worlds (M16) before battle royale; MOBA gated (M15.7) |
| **Windows/FXC compile time grows with new kits and shaders** | The shader budget test, on-demand builds, a Windows CI job (M0.5) |
| **WebSocket head-of-line blocking under packet loss** | Measure in M8.10; keep the transport abstract; move to datagrams if needed |
| **Scope creep** | Milestones with acceptance criteria; non-goals (§1); gates |
| **Doc drift** | The docs-link test; short docs next to code; the plan as the single queue |
| **Cross-engine float drift** | Server authority (D1, D7); canonical hashing; optional `smath` |

---

## 10. Open questions for the owner

1. Names for the games on Scrim (Strike, Heist, Lanes and the battle royale are working titles).
2. Is "Scrim" clear to use (trademarks, Steam, domain, npm, GitHub)? What is the public spelling (Scrim or SCRIM) and the tagline? (Owner actions in M0.2.)
3. Self-hosted servers only, or also official servers (and a master server list)?
4. Battle-royale player count target: 64 or 100?
5. Script language preference: TypeScript/JavaScript (recommended), or Lua for CS2D familiarity?
6. Which comes after Strike: Heist or Lanes? (Recommended: Heist; it's cheaper, and it proves the no-weapon base.)
7. Should competitive Strike keep any sandbox tools (Give, the panel) outside practice mode?
8. Spectator and replay sharing: in scope for v1 servers?

---

## Appendix A — Defect register (audit of `b8c285b`, 2026-09-30)

**Legend**
- Severity: 🔴 high · 🟠 medium · 🟡 low.
- Confidence: **C** = reproduced with a script or traced end to end; **L** = likely.
- **→ Mx** marks the owning milestone.
- Line numbers are as of `b8c285b`. **Re-verify before fixing.**

### A. Sim and gameplay

- **A1 🔴 C — Run-over damage applies on every tick of contact** `src/sim/vehicles/collide.ts:253-265`.
  - `closing` is the hull's contact-point speed, not the speed relative to the soldier. A pickup at ~4.2 m/s into a standing enemy deals 6 × 17 in 0.09 s; the design is one blow.
  - Fix: use relative speed `(v_hull − v_soldier)·n`, and/or per-(vehicle, soldier) contact memory with a cooldown. Test: 1 s of pushing at 4–6 m/s deals exactly one blow. **→ M1**
- **A2 🔴 C — A drone bomb over a covered tile blows up the drone or lands under the roof** `src/sim/projectiles/motion-bounce.ts:241-245`, `:496-530`; `src/sim/drone/drop.ts:36-47`.
  - The bounce motion treats a covered tile as solid above 2.2 m; bombs spawn at 7–14 m. Dust Valley has 1,092 covered tiles.
  - Fix: the roof is a surface in `groundOf` (ground = ROOF when `z ≥ ROOF − ε` on a covered tile); remove the "solid above the roof" branch; one roof query. **→ M1 / M2.5**
- **A3 🟠 C — Vehicles and drones keep their last input during a match freeze** `src/sim/sim.ts:341`; `src/sim/vehicles/vehicle.ts:117-124`; `src/sim/drone/flight.ts:109`.
  - A pickup sped from 6.3 to 16.7 m/s while frozen and killed a frozen enemy.
  - Fix: step seated soldiers with `idleCommand` when frozen, or treat frozen as nobody at the controls. **→ M1**
- **A4 🟠 C — Grenades fall through vehicle roofs and pass through hulls** `motion-bounce.ts:257-266`, `:438-450`.
  - Fix: bodies with a finite top count as ground in `groundOf`/`touchProps`. Test: a grenade rests at z ≈ 1.8 or rolls off. **→ M1**
- **A5 🟠 C — A new match doesn't reset the round** `src/sim/teams/match.ts:136-146`; `src/sim/respawn.ts:131-140`; `src/sim/world/entity.ts:127-128`.
  - `respawn()` never calls `leaveSeat`/`cancelChannel`. `roundScoped` is declared on every kind and read nowhere, so mines, fires, smoke and portals carry into the next match.
  - Fix: `resetForSpawn`; `nextMatch` removes round-scoped entities. **→ M1 (minimal), M5.6**
- **A6 🟠 C — The respawn delay only binds bots** `src/sim/respawn.ts:121-128`.
  - Any Respawn press revives a human after 0.5 s, even when the mode says 10 s.
  - Fix: a mode-level `respawnOnDemand`/`minDeadTime`. **→ M1**
- **A7 🟠 C — A soldier blocked by a body, prop or hull keeps its running speed** `src/sim/collision.ts:132-142`; `src/sim/soldiers.ts:135-143`; `src/sim/drops.ts:225-231`.
  - It fires with a spread cone 23× too wide.
  - Fix: report circle and box pushes, and trim velocity to the actual displacement. **→ M2.6**
- **A8 🟠 C — A broken riot shield leaves the bearer holding nothing** `src/sim/melee/shield.ts:64`.
  - Fix: a central `removeItem`. **→ M2.7**
- **A9 🟠 C — `removeSoldier` leaves permanent portals and undetonatable satchels** `src/sim/portals/place.ts:145-147` (`gunOf` returns `NO_ITEM` when the owner is gone); `src/sim/sim.ts:283-296`.
  - Fix: fizzle when the owner is missing; an `onOwnerGone` hook. **→ M2.8**
- **A10 🟠 C — Non-finite values aren't rejected** `src/sim/damage/damage.ts:109-111` (NaN damage makes a soldier unkillable); `src/sim/collision.ts:26-31,130`, `src/sim/world/blockers.ts:50`, `src/sim/respawn.ts:105` (Infinity hangs the loops); `src/sim/sim.ts:262-266` (`spawnVehicle` doesn't validate).
  - Fix: guards, clamps, `assertFinite`. **→ M1 (damage guard), M3.9**
- **A11 🟡 C — Separation and the stunned path push soldiers into hulls** `src/sim/separate.ts:88-98`; `src/sim/sim.ts:412-421`; `src/sim/soldiers.ts:117-122`. **→ M2.6**
- **A12 🟡 C — A downed drone falls through arcade roofs ~70% of the time** `src/sim/drone/flight.ts:172-190,253-259`.
  - Fix: use the pre-step height. **→ M1 / M2.5**
- **A13 🟡 C — Exit fallbacks are missing; forced exits leave bodies inside hulls and wrecks** `src/sim/seats/seats.ts:126-146`; `src/sim/vehicles/harm.ts:112-128`. **→ M1**
- **A14 🟡 C/L — Hulls ignore dummies, station tables and landed drones; hulls and wrecks never block blasts** (the `wreck.ts` header says they do) `src/sim/vehicles/collide.ts:164-180,243-247`; `src/sim/projectiles/blast-reach.ts`. **→ M1**
- **A15 🟡 C — Shell reloads overfill the tube; the reserve can go negative** `src/sim/items/reload.ts:145-151`; `src/sim/supply/supply.ts:59`; `src/sim/items/inventory.ts:334`. **→ M2.7**
- **A16 🟡 C — Quick-switching resets melee cooldowns** (+33% knife damage rate) `src/sim/items/switching.ts:68`.
  - Fix: per-item `readyAt`. **→ M2.7**
- **A17 🟡 C — Semi-auto weapons fire ~4% below their data rpm** (Glock 384 vs 400) `src/sim/items/trigger.ts:136`.
  - Fix: carry the remainder for kept presses; update `tests/sim-items-trigger.test.ts`. **→ M1**
- **A18 🟡 C — The flamethrower ignores "No reloads"** `src/sim/items/stream.ts:69`.
  - Fix: `spendRound(rules, item, n)`. **→ M2.7**
- **A19 🟡 C — Empty belt stacks evict full ones** `src/sim/pickup.ts:137`. **→ M1**
- **A20 🟡 C — Melee ignores `trigger.press` and the reload state** (the taser drive stun repeats while held and works mid-reload) `src/sim/items/melee.ts:37`. **→ M1**
- **A21 🟡 C — `sinceShot` doubles as "swung"** `src/sim/dark-sight.ts:117-121`; `src/sim/items/melee.ts:62`; `src/sim/melee/shield-hands.ts:48`.
  - A knife swing "lights" the soldier on a dark night; the silenced check uses `held()`, not `wielded()`.
  - Fix: a separate `sinceRound`. **→ M2.7**
- **A22 🟡 C — LOS is asymmetric when an endpoint lies exactly on a wall face** `src/sim/hitscan.ts:168,191,196,203`.
  - Fix: an exclusive end; a fuzz test. **→ M1**
- **A23 🟡 C — `DEFAULT_RULES.teamBotDifficulty` is a shared mutable array** `src/sim/state.ts:530,645`.
  - Fix: deep copy and deep freeze. **→ M1**
- **A24 🟡 L — The status phase iterates `state.entities` while damage can insert entities** `src/sim/damage/status-phase.ts:36-41`.
  - Fix: iterate a snapshot. **→ M1**

### B. Bots acting on information a player wouldn't have

- **B1 🔴 C — MG bots fire suppressive bursts at spots they only heard** `src/sim/bots.ts:400-412`; `src/sim/bot-senses.ts:175-181,230-257`.
  - Fix: seen vs heard memory. **→ M2.3**
- **B2 🟠 C — One hit reveals the shooter's exact position from any range** `src/sim/bot-senses.ts:256` (`e.distance`).
  - Fix: direction only, unless the shot was audible. **→ M2.3**
- **B3 🟠 C — The RPG/M32 choice counts unseen enemies** `src/sim/bot-launchers.ts:62-66`. **→ M2.3**
- **B4 🟠 C — A bot with an empty chainsaw charges forever** `src/sim/bot-arms.ts:58-61,71`; `src/sim/bots.ts:283`. **→ M1**
- **B5 🟡 C — Bots fire at drones they only hear** `src/sim/bot-drone.ts:69-71`. **→ M2.3**
- **B6 🟡 L — Bots toggle worn gear mid-fight, cancelling reloads** `src/sim/bot-kit.ts:328-340`; `src/sim/items/channel.ts:46`. **→ M1**

### C. Fog-of-war leaks in presentation

All are owned by **M2.4** (the fog service) unless noted.

- **C1 🔴 C — Thermal shows hidden enemy vehicles and hidden beam/stream shooters through walls** `src/client/systems/thermal.ts:219-237,126-130,172-177`.
- **C2 🔴 C — Tyre tracks of hidden vehicles are stamped as permanent decals** `src/client/systems/vehicle-fx.ts:139-146` (stamped before the `!t.seen` check).
- **C3 🔴 C — The soldier fade carries across respawns; new bodies start at `seen: 1`** `src/client/systems/soldiers.ts:188,205-216,425,471,492`.
- **C4 🟠 C — Sound pings ignore deafness and weather** `src/ui/ui-events.ts:316-321`. **→ M2.2**
- **C5 🟠 C — Soldier-attached effects skip the dark-night rule** (`canSee`, or `canSeeSoldier` without an id) `effects-impacts.ts:269`, `shields.ts:123-127`, `melee-fx.ts:131-135`, `effects-wall-blood.ts:189`, `effects-barrels.ts:61`, `stream-fx.ts:365`, `throwables-fx.ts:291,308`, `deployables.ts:135` (all in `src/client/systems/`).
- **C6 🟠 C/L — Hull passengers still get their shield, status looks and thermal body drawn** `shields.ts:136-141`, `status-fx.ts:226-271`, `thermal.ts:143-156`.
- **C7 🟠 C — `effects-drone.ts` has no fog check, no budget and no tracer wait** `src/client/systems/effects-drone.ts:50-58,65-83`.
- **C8 🟠 C — Launcher and laser lights reveal hidden shooters** `effects-launchers.ts:65-66`, `beams.ts:191,292-312`.
- **C9 🟠 C — Taser wires show a hidden shooter for 7 s and run on real time** `taser.ts:180-190,298,375-391`.
- **C10 🟠 C — Name tags, radar and the take-control picker use three different "seen" rules** `src/ui/game-ui.ts:299-307,358-364,425-431`; `src/ui/take-control.ts:192-198`.
- **C11 🟡 C — The tripwire hum ignores walls** `src/audio/deployables-loops.ts:50-68`. **→ M2.2**
- **C12 🟡 L — GPU fog and CPU visibility disagree beyond 32 smoke holes** `src/client/frame-builder.ts:318-331`; `src/client/visibility.ts:140-141`. **→ M2.1**

### D. Visual bugs

- **D1 🔴 C — An early respawn freezes the corpse mid-fall for 30 s** `src/client/systems/soldiers.ts:205-216,301-306`; `src/client/rig/rig.ts:452-457`.
  - Fix: the corpse owns its `DeathInfo`; the respawned soldier gets a new rig. **→ M1**
- **D2 🔴 C — The vehicle body spring blows up on long frames** (explicit Euler with raw dt ≤ 0.25 s) `src/client/renderers/vehicle.ts:248-253`.
  - Fix: sub-step (`stepSpring1` in `rig/torso.ts`). **→ M1**
- **D3 🟠 C — Pause or any settings change snaps the camera while driving, manning a gun or flying** `src/client/game.ts:319`. **→ M2.9**
- **D4 🟠 C — Cancelling a set-down channel pops the body up 0.38 m** `src/client/rig/rig.ts:299,226-235`; `src/client/rig/actions.ts:255-263`.
  - Fix: an eased kneel. **→ M1**
- **D5 🟠 C — The last grenade thrown shows a phantom grenade being lowered** `src/client/rig/actions.ts:223-235`. **→ M1**
- **D6 🟠 C — Hands float off grips; reload keys are out of reach** (flamethrower 23.6 cm, AWP 2.7 cm, RPG muzzle reload 27 cm) `src/client/rig/rig-arms.ts:150-157,184-185`; `src/client/looks/fire-gas/looks.ts:103-107`; `src/client/rig/reload-muzzle.ts`.
  - Fix: a reach test per look. **→ M1**
- **D7 🟠 C — Reload keyframes assume one stage table** (laser 0.43 s off) `src/client/rig/reloads.ts:91-153`. **→ M1 / M4.10**
- **D8 🟠 C/L — Falls and blast shoves ignore vehicles and wrecks** `src/client/rig/fall-room.ts:34-37`; `src/client/rig/corpse-push.ts:112`. **→ M1**
- **D9 🟡 L — `pow(negative, 2.0)` in 14 of 63 programs; no NaN guard before bloom** `src/render/glsl/materials-top.ts:78`, `materials-wall.ts:212`, `particles.ts:316,370`, … **→ M1**
- **D10 🟡 C — Trails spawn per rendered frame at tick positions** `src/client/systems/effects-grenades.ts:145-154`, `projectiles.ts`, `effects-mortar.ts:193-198`, `taser.ts:325`. **→ M1**
- **D11 🟡 C — Hits on vehicles, drones and mines show before the tracer arrives** `vehicle-fx.ts:276-286`, `effects-drone.ts:50-54`, `deployables.ts:204-214`. **→ M1**
- **D12 🟡 C/L — Caches keyed by entity id survive a restart** `src/client/systems/projectiles.ts:95-107`; `src/sim/world/world.ts:171`; `src/client/systems/flares.ts:73-78`. **→ M2.8**
- **D13 🟡 C — The flashbang afterimage is wiped by a resize mid-fade** `src/render/renderer.ts:225,376-379`. **→ M1**
- **D14 🟡 L — The HDR colour target is never cleared; 4 scene programs must classify pixels identically** `src/render/renderer.ts:458`; `src/render/glsl/scene.ts:145-151`. **→ M1**
- **D15 🟡 C/L — Shader `TIME` is unbounded float32** `src/render/frame-uniforms.ts:128`. **→ M1**
- **D16 🟡 C — Column blasts shake the camera 0.4 at any distance** `src/client/systems/deployables-blasts.ts:97`. **→ M1**
- **D17 🟡 L — The drone-feed HUD overlaps the kill feed and mode bar** `src/ui/css/drone.css`, `marks.css:286-297`, `mode.css:9-13`. **→ M1**
- **D18 🟡 C — Unseeded `Math.random` in client systems** `flares.ts`, `portal-effects.ts`, `taser.ts`. **→ M1**
- **D19 🟡 C — The portal's closing size is copied from sim content** `src/client/renderers/portal.ts:130`. **→ M4.10**
- **D20 🟡 C — The `useModel`/`wield` A/B tools swap only the drawn model** `src/client/looks/model-items.ts`. **→ M1**

### E. Renderer robustness and compatibility

- **E1 🔴 C — No GL error is ever read; occlusion rows fail open** (`OCC_FAR`) `src/render/gl.ts:71-98`; `src/render/occlusion.ts:38-41`.
  - Fix: probe draws with `getError()`; fail-closed clear; `?gldebug`. **→ M1**
- **E2 🔴 C — Any program link failure halts the game, including background pre-warms** `src/render/program-builds.ts:169-176,259-262`.
  - Fix: a "failed" state; optional programs degrade. **→ M1**
- **E3 🔴 C — Without `KHR_parallel_shader_compile`, pre-warm blocks one full build per frame during play** `src/render/program-builds.ts:160-166`; `src/render/renderer-programs.ts:198-203`. **→ M1**
- **E4 🔴 C — WebGL context loss is unrecoverable** (no `preventDefault`, no restore; may show a bogus compile error) `src/main.ts:112-115`. **→ M1**
- **E5 🟠 L — Per-body framebuffer switches inside the HDR pass** (expensive on tile-based GPUs) `src/render/renderer.ts:639,657-679`; `src/render/body-scratch.ts:193-203`. **→ P.3**
- **E6 🟠 C — GL state and texture units are kept by convention; helpers clobber the active unit** `src/render/gl.ts:159`, `level-textures.ts:128,134`, `face-decals.ts:165`, `portal-views.ts:91`, `body-scratch.ts:221,238`.
  - Fix: a scratch upload unit; a pass helper; a mock-GL state test. **→ M1 / P**
- **E7 🟠 C — Synchronous `checkFramebufferStatus` on every target allocation; adaptive steps reallocate everything** `src/render/gl.ts:237`; `src/render/renderer.ts:207-236`. **→ P**
- **E8 🟠 C — One broken tile re-uploads the 6.3 MB wall-distance field; `changeTile` bumps `map.version` on hp-only changes** `src/render/level-textures.ts:118-141`. **→ M16** (before breakable walls)
- **E9 🟡 C — Map textures (3072 × 2048 on Dust Valley, ~63 MB) exceed the guaranteed 2048, and `MAX_TEXTURE_SIZE` is never queried** `src/render/decal-layout.ts:8`; `decals.ts:101-105`; `melt-layout.ts:147`. **→ M1, M16**
- **E10 🟡 C — The texture-unit registry is split; the comment says "12+ free" while 12–15 are taken** `src/render/glsl/common.ts:15-33`; `portal-views.ts:24-26`. **→ M1**
- **E11 🟡 C — Teardown is incomplete; the body scratch only grows (up to ~67–134 MB)** `src/render/body-scratch.ts:209-241`; quad buffers in `decals.ts`, `face-decals.ts`, `heat.ts`, `melt.ts`, `gas.ts`. **→ M1** (needed by E4)
- **E12 🟡 C — The portal "blank" texture is black only because it is incomplete** `src/render/portal-views.ts:87-95`. **→ M1**

### F. Performance and budgets

- **F1 🔴 C — Particle thinning uses pool capacity, not the quality budget** (Low/Medium drop tracers) `src/client/systems/effects-core.ts:40-45`; `src/client/quality.ts`; `src/client/particles.ts:223-224`. **→ M1**
- **F2 🔴 C — One mortar or RPG impact fills the 10 timed-light slots for ~4 s, so no muzzle flash lights** `effects-core.ts:22-24,60-71`; `effects-blasts.ts:268-294`. **→ M1**
- **F3 🟠 C — The bounce motion scans every map prop per event and sub-step** (85% of grenade cost; `throwArc` 9.8 ms) `src/sim/projectiles/motion-bounce.ts:257,428-450,536`. **→ P**
- **F4 🟠 C — Drone-feed and targeting overlays are full-viewport canvases at up to 2× DPR, never released** `src/ui/drone-feed.ts:104-109,166-176`; `src/ui/targeting.ts:115-118,175-186`. **→ P**
- **F5 🟠 C — The minigun on a body plays 64 body-hit cues per second** (16 nodes each) `src/audio/cues.ts:156`. **→ M1**
- **F6 🟠 L — Every wall echo creates a `DelayNode` sized for 0.5 s** `src/audio/engine.ts:240-255`. **→ P**
- **F7 🟡 L — The per-frame particle list is shared in registration order; perf-stress fills it** `src/client/particles.ts:144,284-285`. **→ P**
- **F8 🟡 C — Pathfinding allocates map-sized buffers per call; hazard replans every tick; O(n²) soldier scans** `src/sim/pathfinding.ts:48-50`; `src/sim/bot-hazards.ts:86,93`. **→ M5.8**
- **F9 🟡 C — Audio loops set every param every frame** (~17k events/s) `src/audio/spin-loops.ts:166-194` and the other loop files. **→ P**
- **F10 🟡 C — Weather and ambience beds never stop once built** `src/audio/weather-sound.ts:86-88,158-180`; `src/audio/ambience.ts:58-66`. **→ P**
- **F11 🟡 C — The radar fully redraws every frame, even paused** `src/ui/radar.ts`. **→ P**
- **F12 🟡 C — Forced layout in the HUD (`offsetWidth` replay); DOM writes bypass the change-checking helpers** `src/ui/dom.ts:85-89`; `channel-bar.ts:153`; `killfeed.ts:44`; `floaters.ts:135`; `take-control.ts:179-188`. **→ P**
- **F13 🟡 C — Per-frame garbage** (frame uniforms, `LightView`s, `Camera.view()`, tracer filters, map-lights, beams, `movedPose`, `RigInput`, `anchorAt`). **→ P**
- **F14 🟡 C — Catch-up is capped by tick count, not time; effect clocks run ahead of the sim during hitches** `src/client/loop.ts:19,28-31`; `src/client/game.ts:116,469-493`. **→ P / M7**

### G. Audio, input and UI

- **G1 🔴 C — Looping sounds keep playing while paused and in background tabs** (nothing suspends the context) `src/audio/director.ts:375-423`; `src/client/systems/audio.ts:58-65`. **→ M1**
- **G2 🟠 C — A gamepad disconnect leaves its actions held; releasing one device releases an action another holds** `src/core/input.ts:236-244`. **→ M1**
- **G3 🟠 C — Any client-system, audio or renderer-lookup exception halts the game; DOM-initiated sim mutations aren't caught; no global error hooks** `src/client/game.ts:419-434,440-466`; `src/core/events.ts:20-24`. **→ M1.f**
- **G4 🟡 C — URL options:**
  - `?mode=constructor` or `?mode=toString` crashes boot (a plain-object lookup); `?map=typo` and `?teams=typo` are fatal
  - `?ai=false` is ignored; `?minutes=1e308` gives Infinity
  - `?teams` is unbounded (241 soldiers)
  - `src/client/url-options.ts:44-62`; `src/sim/teams/modes.ts:97-114`; `src/sim/world/kinds.ts:26,68`
  - Fix: `Object.hasOwn` or `Map`. **→ M1**
- **G5 🟡 C — Restart, take control and loading leak input state** (toggled crouch, latched presses, stale `localId`) `src/client/game.ts:343-359,377-390,526-535`; `src/client/controls.ts:86-93`. **→ M2.10**
- **G6 🟡 L — A trackpad wheel cycles weapons every frame; bindings ignore focused text fields** `src/core/input.ts:328-334,267-273`. **→ M1**
- **G7 🟡 L — `unlock()` resumes the audio context only from "suspended", not "interrupted"** `src/audio/engine.ts:128`. **→ M1**
- **G8 🟡 C — Tinnitus ignores the Effects volume** `src/audio/synth-grenades.ts:185-187`; `src/audio/engine.ts:360-361`. **→ M1**
- **G9 🟡 C — The team colour is interpolated raw into `style` attributes** `src/ui/killfeed.ts:52`; `src/ui/hud-view.ts:258`. **→ M1 / S.4**
- **G10 🟡 C — Names have no width limit** (`src/ui/css/marks.css`, `mode.css`). **→ M1**
- **G11 🟡 C — Fog of war and pings are client preferences in localStorage** `src/ui/prefs.ts:19,33`. **→ M3.12**

### H. Multiplayer readiness and determinism

- **H1 🔴 C — Sim maths differs across JS engines; `stateHash` compares exact bits.**
  - JSC vs V8: `hypot` differs on 35% of inputs, `atan2` on 18%; a 3v3 fight's hash diverges at tick 2; 3 of 15 golden scripts fail under Node.
  - `src/sim/hash.ts`; ~450 transcendental calls in `src/sim`. **→ D1/D7, M3.11**
- **H2 🔴 C — Sim inputs bypass the command stream** (weather and time pushed per frame; bot view from the local camera; sandbox actions from DOM handlers; systems get the mutable `Sim`) `src/client/game.ts:148-168,313-331,475-477,497-519`; `src/sim/sim.ts:161-163`. **→ M3.1–M3.4**
- **H3 🟠 C — A missing command means "every button released"** `src/sim/sim.ts:104-105,340`; `src/sim/command.ts:96-98`. **→ M3.5**
- **H4 🟠 C — `stateHash` changes after a JSON round trip** (−0, NaN, holes) `src/sim/hash.ts:26-29,37-56`. **→ M3.6**
- **H5 🟡 C — Listeners run inside `step()` before internal consumers, unisolated** `src/sim/sim.ts:165-173`; `src/core/events.ts`. **→ M3.7**
- **H6 🟡 — One RNG stream for gameplay and cosmetics** `src/sim/drops.ts:174`; `src/sim/death.ts:104`. **→ M3.8**
- **H7 🟡 (🔴 once multiplayer) C — The debug API (full state, input injection, teleport) and the bench client ship in production** `src/main.ts:104,109-110`; `src/client/debug.ts:61-143`; `tools/build.ts`. **→ M0.14**
- **H8 🟡 — Controls are sticky entity fields** (`throttle`, `stick`), reset only by the seated soldier's step. **→ M1 (with A3), M3**
- **H9 🟡 — Visibility is computed only on the client; free-for-all shares no team sight; the server can't filter per player.** **→ M2.1, M7**

### J. Architecture and maintainability

- **J1 🟠 C — Runtime import cycles** (a 42-file SCC in the sim; client ↔ UI). **→ M0.6 (detect), M4.5 (fix)**
- **J2 🟠 C — The renderer imports game content and constants from `client/`** `src/render/renderer.ts:28`; `src/render/model-atlas.ts:32`; several `src/render/glsl/*`. **→ M4.4**
- **J3 🔴 C — ~17 hand-rolled fog predicates** (the root of section C). **→ M2.4**
- **J4 🟠 C — `Game` is a god object; module singletons; no real `dispose()`** `src/client/game.ts`. **→ M4.9**
- **J5 🟠 — `renderer.ts` orchestrates passes by hand, with prerequisites in comments.** **→ P**
- **J6 🟠 C — The model atlas is at capacity** (64/64 materials, `ANIM` 15/16, drone 60/64 parts, showcase models in production) `src/render/model-atlas.ts:44-47,115-122,261`; `src/client/looks/model-types.ts:79`; `src/client/looks/models.ts:32`. **→ M4.7**
- **J7 🟠 C — Each renderer has its own missing-look policy** (drone throws every frame, halting the game; vehicle, wreck and mine draw nothing); completeness is tested only for items. `src/client/renderers/drone.ts:85,117`; `vehicle.ts`; `wreck.ts:47,67`; `mine.ts:74`. **→ M4.2**
- **J8 🟠 C — Duplicated item-family logic; ad hoc inventory removal (`unstow` in 5 places); hand timers on the soldier.** **→ M2.7**
- **J9 🟠 C — Three roof models, four movement paths, owner cleanup listed by hand.** **→ M2.5, M2.6, M2.8**
- **J10 🟠 C — Sim facts copied into the client without tests** (reload stages, portal size, pump/bolt timings, prop heights). **→ M4.10**
- **J11 🟡 C — Content cross-references are validated only by tests; code hardcodes content ids.** **→ M4.2**
- **J12 🟡 C — Legacy and test-only code in `src`; 26 files over 400 lines; hand-maintained pose field lists** (`liftPose` misses `shield`, `shieldThrust`, `shieldTurn`, `weapon.crane`). **→ M4.11**

### K. Tooling, tests, CI and docs

- **K1 🔴 C — No CI, hooks or merge gate.** **→ M0.4**
- **K2 🟠 C — An order-dependent test failure:**
  - `tests/sim-bot-kit.test.ts:26-27` adds `test-bot-gas` to the global `AREAS` at import, so `tests/areas-looks.test.ts:72` fails in single-process runs.
  - Seven more files mutate global registries; `TEST_TEAM_DEFS` ship in production `TEAMS`.
  - **→ M0.3**
- **K3 🟠 C — Unpinned toolchain:**
  - `bun.lock` v2 vs older Bun (1.3.11 rewrites it); `--parallel=8` silently ignored by older Bun
  - TypeScript only a peerDependency; `@types/bun: "latest"`
  - a Bun 1.3.11 engine bug breaks `tests/shader-dynamic-index.test.ts`
  - **→ M0.1**
- **K4 🔴 C — No automated shader compilation; the harness uses ANGLE-GL on Mesa d3d12, not D3D11/FXC like Windows players** `tests/shader-budget.test.ts`; `tools/shot.ts:48`. **→ M0.5**
- **K5 🟠 C — The dev server binds 0.0.0.0, with an unauthenticated file-writing `POST /__bench`** (no size, origin or content-type checks; traversal is blocked) `index.ts:7-13`; `tools/bench-route.ts:18-37`. **→ M0.8**
- **K6 🟠 C — The build doesn't type-check; `start` doesn't serve `dist/`; no sourcemaps or compression.** **→ M0.7**
- **K7 🟠 C — The shot harness is tied to the author's WSL machine** (hardcoded Chrome path, d3d12, NVIDIA); "one browser at a time" isn't enforced; fixed output directory; inflated timeouts. **→ M0.10**
- **K8 🟠 C — Hand-merged registries** (`tools/scenarios/index.ts` is one 763-character line with 28 conflict merges; `cues.ts`, `events.ts`); `noUnusedLocals: false`. **→ M0.9, M4.6**
- **K9 🟠 C — Status docs cite deleted files** (`docs/plan-status.md`: `sim/weapons-data.ts`, `grenade-physics.ts`, `blast.ts`, …); ROADMAP lists done work as open; the bandage heals 20, not the documented 10. **→ M0.11**
- **K10 🟠 C — `CLAUDE.md` points agents at the finished PLAN.md and an absolute path on the owner's machine.** **→ M0.11**
- **K11 🟠 C — Tests pin exact source text** (`toContain` on TS and ~126 GLSL substrings; draw order by `indexOf`). **→ §7 policy; replace gradually**
- **K12 🟠 C — No fake `AudioContext` or DOM; tooling untested** (`safeFileName`, the PNG decoder). **→ M1.g, M0.8**
- **K13 🟡 C — Docs are huge, dense and the most-edited files** (ARCHITECTURE 157 KB, foundation.md 259 KB). **→ M0.11**
- **K14 🟡 C — The golden master is platform-bound and frequently re-recorded; no binary merge.** **→ M0.12**
- **K15 🟡 C — Soak tests dominate the default suite.** **→ M0.13**
- **K16 🟡 C — ~2,386 untyped JS strings in shot scenarios.** **→ M0.10**
- **K17 🟡 C — Regex lints have blind spots** (side-effect and dynamic imports; no minimum file count; no ESLint or Biome). **→ M0.6**
- **K18 🟡 C — The item-id lint knows only the original 8 ids** `tests/looks-lint.test.ts:32`. **→ M0.6**
- **K19 🟡 C — `.gitignore` gaps** (the template's mangled `_.log`). **→ M0.15**
- **K20 🟡 C — Fixtures miss risky configurations** (budget < capacity, night fog, vehicle, drone, taser and thermal fog, hull passengers). **→ M1.g, M2**

---

## Appendix B — Glossary

| Term | Meaning |
| --- | --- |
| **Scrim** | The platform's name (formerly Echo Strike). In gamer slang, a practice match. |
| **Tick** | One 1/64 s step of the simulation |
| **Command** | One soldier's input for one tick (move, aim, buttons/actions, slot, target) |
| **SimAction** | A tick-stamped, logged non-movement input: sandbox, admin, buy, rules change… (M3.1) |
| **Sim / SimState** | The deterministic simulation, and its plain-data state |
| **Entity kind** | A registered type of world object (projectile, area, mine, vehicle, unit…) with its step, phase, shape and damage response |
| **Registry / content set** | A frozen, validated set of definitions by id. A content set is all of a match's registries, built from its packages. |
| **Package** | A game or feature bundle with a manifest: rules, content, maps, bots, HUD, input map, looks |
| **Kit** | An optional engine-level gameplay module packages build on (economy, rounds, abilities…) |
| **Perception service** | The single implementation of "who can see or hear what", used by everything |
| **2.5D line rule** | A solid tile blocks a line only where the line passes below its top |
| **Fog of war** | Not drawing (or, online, not even sending) what the local player can't perceive |
| **Team sight / sightings** | What a team currently sees, and where enemies were last seen (the radar) |
| **Interest management** | Server-side filtering of what each client receives |
| **Snapshot / delta compression** | Periodic world state sent to clients, encoded relative to the last state the client acknowledged |
| **Prediction / reconciliation** | The client simulates its own soldier ahead of the server, then corrects to authoritative state |
| **Lag compensation** | The server rewinds targets to the shooter's view time to judge a hit |
| **Listen server / dedicated server** | The host plays on the server / a headless server process |
| **Golden master** | Byte-exact recorded event logs of scripted sim runs (`tests/golden/`) that catch behaviour changes |
| **Shot harness** | `tools/shot.ts`: Playwright scenarios that drive the game and capture screenshots |
| **Look / model atlas** | Presentation data for a definition; parametric models packed into one texture and drawn by one GLSL loop |
| **ANGLE / FXC** | Chrome's GL-on-D3D layer, and Microsoft's HLSL compiler it uses on Windows (slow to compile) |
| **Brain** | A bot AI implementation registered by id; it turns a perception-filtered view into Commands |
