# 2. Where the project is today (as of `b8c285b`, 2026-09-30)

> Part of the [Scrim plan](README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** As of `b8c285b`, before the rename and the desktop app. Since then: `window.__echo` is
`window.__scrim`; the dev server runs on port 4433 on this machine (`PORT` in `.env`; 3000 without it); the suite is
green on Bun 1.4.2 (the "3 failures" in §2.7 came from Bun 1.3.11); the desktop app lives in `desktop/`; pings, the
freeze grenade and fire drawn as volumes were added.

---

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

**Added since the audit (the lead, 2026-10-06; search for the rest):**

| Path | What |
| --- | --- |
| `src/sim/strike/` | Strike: the round machine (`round.ts`), sides, reset, economy, buying, the objective's hooks (`objective.ts`), invariants, secrets; the bomb (`bomb*.ts`, data in `content/strike-bomb.ts`); the bots' plans (`bot-*.ts`, the "strike" brain; `src/sim/bot-plan.ts`) |
| `src/maps/dust-strike/` | Dust Strike, Strike's map: two sites, buy zones and callouts as regions (`sim/map-regions.ts`) |
| `src/sim/round-reset.ts`, `round-restore.ts`, `world/start.ts` | A new round (`resetForRound`, the `roundReset` event): round-scoped things cleared, the map's pieces put back as the match began; the client forgets its marks (`client/round-clean.ts`, a `clearRound` hook on every system that keeps marks) |
| `src/sim/events-*.ts` | Parts of the event map (`events.ts` is at its size): sonic, light, nature, air, interest, presence, strike, round, build |
| `src/sim/field-groups.ts`, `src/sim/interest/` | What each client may know: every state field's group, every event's class (M7) |
| `src/server/`, `src/net/` | The match server, the loopback and WebSocket links, the wire format (M7, M8) |
| `src/ui/shell/`, `src/ui/tips/` | The shell (menu, settings, console, pause, results, join and host) and the loading screens' tips (data) |
| `src/audio/around.ts` | HRTF placement of sounds marked `around` (footsteps, D28) |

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
