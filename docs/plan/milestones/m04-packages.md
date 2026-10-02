# M4 — Content sets and the package architecture *(size XL; after M0 and M3)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Deferred (D17: game-first). Packages are extracted once two different games exist on
today's code (Strike and Heist), so the manifest is shaped by real needs. The layer lint (M0.6) can come earlier; the
directory move (M4.4) only when the tree is quiet. M4.7 (model atlas v2) was pulled forward and is **done** (2026-10-02: 2048
materials, 128 animations, 256 parts a model; see J6 in the defect register).

---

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
