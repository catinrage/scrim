# M3 — Pure sim inputs, state and replays *(size L; after M0; parallel to M1 and M2)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** M3.11 is no longer optional (D18): the sim's maths goes through `smath`, so results are
bit-identical in Bun (JavaScriptCore) and in V8 (Chrome, the desktop app, Node). Reason: single player runs its server
inside the client (V8) while tests and dedicated servers run in Bun, and a replay must play on both. Doing now:
`track/smath` (landed). **What M3 must deliver before the client/server split, from the network spike**
([../spikes/net.md](../spikes/net.md)), in two tracks:
- *The boundary* — **done** (`track/sim-boundary`, 2026-10-02; the golden master unchanged): `Sim.dispatch(action)` with
  a logged action list and `ActionPlayback` (`src/sim/actions.ts`); a frozen read-only view for the client
  (`src/sim/view.ts`, `ctx.sim`, `ctx.dispatch`); the hour, moon and weather as sim state (`state.env`, set per mode by
  `GameModeDef.env`); the bot view as a rule; the missing-command policy (`rules.commandHold`, 16 ticks); fog of war and
  sound pings as rules; `createMatch` in `src/sim/recipe.ts`; `SimDriver`/`LocalDriver` in `src/client/driver.ts`.
  Tests: 60 against 144 fps give the same hash every tick; the action log plus commands replays a session. *Left:*
  pause and slow motion are the local driver's clock, not actions; debug operations are not gated (a server must);
  the local driver keeps only the newest 2048 actions, so M3.10 needs its own record; `ModeHud.bots/map` duplicate the
  mode's (a test keeps them equal).
- *The state* — **done** (`track/sim-state`, 2026-10-02): `sim.snapshot()` / `sim.loadState()` (every golden script
  continues exactly when loaded; 0.03 ms each at 5v5) and a canonical hash that costs 0.07 ms (it was 0.54);
  listeners run once the tick is whole, each isolated, with `{tick, seq}` as their second argument; three RNG streams
  (`src/sim/random.ts`: gameplay, bots, cosmetic); finite guards and `assertFinite(state)`; every field in a group
  (`src/sim/field-groups.ts`: a field without one does not compile; `projectState/Soldier/Entity`); `stepSoldier` with
  an inert context and `predictSoldier` (`src/sim/predict.ts`: 99.7 % of a busy player's steps match the server on
  every field); replays (`src/sim/replay.ts`, `bun tools/replay.ts record|check`, `?record=1`, `?replay=<file>`): a
  bot match and a player's match replay to every hash in Bun and under V8. The tick's cost is unchanged. *Left:*
  prediction of blows taken, death and respawn, statuses, separation and seats, and matching predicted events with
  the server's (M8); a replay screen and save button, replay files in the desktop app, a server's recorder; `?replay=`
  was never tried in a browser; debug actions in a replay run ungated; a snapshot is valid within one build only.
  *Judgment calls to revisit in M7:* hp and armour as owner-only, mode state as public (Heist's holds the guards'
  last sight), a door's `locked` and a mount's ammo as presence.
- Later, with the codec (M8a): timers as deadline ticks.
**M3 is complete.** Next on this line: M7, once `track/shell-session` has landed (both rework how `Game` holds a match). Replays (M3.10) are in scope for the first servers (D23): a file of inputs,
seed and content hash that plays on any machine, which D18 makes possible.

---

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
