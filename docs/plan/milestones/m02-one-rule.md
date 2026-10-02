# M2 — One rule, one implementation *(size L; after M0; parallel to M1 and M3)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** Order: M2.5 (one roof query) rides with A2/A12 now. Next: M2.3 (bots: seen vs heard)
with M2.1 (the perception service, which the server's interest management also needs). M2.4 (the client fog service) is
reduced to the three high-severity leaks (C1–C3, in M1): once the server stops sending what a player can't perceive
(M7.5), most client-side leak fixes are unnecessary. M2.2 and M2.6–M2.10 when a game or the netcode needs them.

**Status (2026-10-02).**
- ☑ **M2.5** (one roof query): `roofAt`, `overRoof`, `groundUnder` in `src/sim/roofs.ts`.
- ☑ **M2.1** (the perception service): `src/sim/perception/` — `canSee(ctx, viewer, target)`,
  `canSeePoint(ctx, viewer, x, y, z)`, `seenBy(state, team, id)`, `openLook`/`closeLook`; inside a look each soldier's
  view frame is built once and each pair's line traced once. The golden master was byte-identical across the port.
  Bot cost, 32 bots on Dust Valley: 0.448 → 0.445 ms a tick, worst 6.35 → 4.84 ms. *Left:* a tick still has two looks
  (bots before anyone moves, teams after); mine spotting, the drone camera and the client fog are not behind the
  service; a *player's* view (camera, scope, drone eye, portal windows) is not in it yet, and M7's filter needs that.
- ☑ **M2.3** (bots: seen against heard): `src/sim/bot-memory.ts`, read through `seenOf`, `lastSeen`, `foeSeen`,
  `lastHeard`, `ageOf`, `doubtOf`, `leadOf`. A guard brain's reaction to a sound goes in `heardBy` in
  `src/sim/bot-senses.ts` (a comment marks the seam). Only the `fight` golden script was re-recorded.
- ☑ **M2.2** (the hearing service): `hearsAt` in `src/sim/perception/hearing.ts`, with one table of reaches; walls and
  closed doors cut a sound's reach. Landed with Heist's guards.

---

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
