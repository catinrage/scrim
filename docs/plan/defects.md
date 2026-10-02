# Appendix A — Defect register (audit of `b8c285b`, 2026-09-30)

> Part of the [Scrim plan](README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes.** Statuses are kept here by the lead: agents report what they fixed (with the test), and never edit this
file. Re-verify a defect before fixing it.

## Fixed

| Id | Fixed in | Test | Notes |
| --- | --- | --- | --- |
| A1 | `c844f7d` | `tests/sim-run-over.test.ts` | One blow per contact, judged by relative speed; `VehicleEntity.struck` holds the pair until 0.5 m apart. A soldier's own speed toward the hull adds nothing (stale velocities, A7). |
| A2, A12 | `1564a9b`, `7650597`, `6572649` | `tests/sim-roofs.test.ts` | One roof query (M2.5): `roofAt`, `overRoof`, `groundUnder` in `src/sim/roofs.ts`, used by the sweep, the bounce motion and the drone's fall. |
| A3 | `633169b` | `tests/sim-frozen-controls.test.ts` | Also the visible part of H8. The control fields are still sticky: the full fix stays in M3. |
| A4 | `60b0f95` | `tests/sim-grenade-hulls.test.ts` | What rests on a hull's roof falls when the hull drives off. |
| A10 | `9c984f1`, `20f027e` | `tests/sim-non-finite.test.ts` | Left for M3.9: the same unguarded tile loop in bot-nav `roomFor`, `roomForHull` and the hull's `solids`. |
| B1, B2, B3, B5 | `e37b759`, `455a3a3`, `21d536e`, `0ff6029`, `3dbe558` | (the bot fairness tests) | Bots keep what they saw apart from what they heard (`src/sim/bot-memory.ts`). A bot that only hears you walks to about where the sound was, looks round and gives up after 7 s; it never shoots, suppresses, grenades or pre-aims there. A hit from out of earshot gives a direction, not a position. Fights are as intense as before (5v5, 12 min: 521 → 523 deaths on Dust Yard). |
| B4, B6 | `cd2e67f`, `3235dda` | | A bot with a dry chainsaw takes its gun or goes to refuel; nothing worn is toggled with a foe in sight or mid-reload. |
| C12 | `d38cc6e` | | The sim keeps no more smoke holes than a frame carries. |
| C1 | `5a6f527` | `tests/thermal-fog.test.ts` | Hidden vehicles and beams send no heat. Left for the fog service (M2.4): an abandoned warm vehicle, burning wrecks and fires still show heat through walls. |
| C2 | `1a9189e`, `768a3d3` | `tests/vehicle-tracks-fog.test.ts` | The vehicle's "seen" rule is shared as `hullSeenByEye` (`src/client/renderers/fog.ts`). |
| C3 | `c9310e7` | `tests/soldier-seen.test.ts` | |
| D1 | `ce83ad3` | `tests/soldier-corpse-respawn.test.ts` | |
| D2 | `d39f684` | `tests/vehicle-springs.test.ts` | |
| E1 | `f5d5f78`, `54be31f`, `dd4440c` | (the guard's tests, with a recording fake GL) | Every program is probed with one draw when built and its GL error read; `?gldebug=1` reads errors after every pass; occlusion rows fail closed (`OCC_BLOCKED`). Probed clean on WSL/Mesa (60/60), Windows Chrome on Vulkan (60/60) and on D3D11 (66/66). |
| E2 | `43ef74a` | | A failed build is a state: required programs give an error screen, optional ones are skipped. Follow-up under way: everything that carries gameplay information is required, and a skipped effect shows a notice. |
| E3 | `64043de`, `f30b64c` | | Without `KHR_parallel_shader_compile` (the Vulkan backend) everything is built and probed behind the loading bar; nothing builds in play. Cost: a cold driver cache takes about 50 s once (measured on a loaded machine), a warm one about 7 s. |
| E4 | `aafc2c5` | | Minimal: a clear screen ("The graphics context was lost — press F5 to reload"). A full restore (with E11) is not done. |
| F1 | `45ccb77` | `tests/effects-quality-budget.test.ts` | |
| F2 | `4c0a32f`, `4125ee0` | `tests/effects-light-slots.test.ts` | Lingering lights (longer than 0.75 s) hold at most 8 of the 10 slots, decided at spawn, so none pops off; a flash only ever replaces another flash. A mortar lights 6 of its 9 burning bits, keeping one slot for a second blast's glow (`GLOW_SLOTS` in `effects-core.ts`). |
| G1 | `2f3e95f` | `tests/audio-suspend.test.ts` | The pause menu is now silent; volume previews come with the shell's settings (SH.4). |
| H1 | `533a394`, `9d1ba73`, `22d3701`, `4beb401` | `tests/golden/v8.test.ts`, `tests/smath-lint.test.ts` | The sim's maths goes through `src/core/smath.ts` (fdlibm): 15 of 15 golden scripts reproduce byte for byte under Node 22 (before: 12 by the logs, 7 by state hash). Cost in Bun: 0–5 %. `**` and `Math.pow` are banned in the sim (`x ** 3` differs between engines on 27 % of inputs). Left: `inBotView` recomputes its trig per candidate (passed to `track/bots-seen`). |
| H4, H5, H6 | `61e7f63`, `04b9725`, `3ba66f0`, `09c0f74` | (the snapshot, event and RNG tests) | A canonical hash that survives a JSON round trip; listeners after the tick, isolated, with tick and sequence; gameplay, bot and cosmetic RNG streams. |
| J6 | `c82745c5`, `a41f0d80`, `467ba4c8` | `tests/looks-atlas-limits.test.ts` | The model atlas's second encoding: 2048 materials, 128 animations, 64 patterns, 256 parts a model (pages of 64, followed only by the `model-paged` program); every overflow throws at pack time naming the model, the part and the limit; a head-room test fails at 75 % full; the showcase models are out of the game's atlas. 78 stills before and after: identical. Left: the burnt-tyre test in the model loop costs about 8 % of the models' draws (a pack-time flag would remove it). |
| K2, K3, K19 | `track/toolchain` | `tests/test-defs.test.ts`, `tests/toolchain.test.ts` | Test isolation, the pinned toolchain, `.gitignore`. |
| K4 | `330210b` | | In part: failed programs and GL errors are in the boot report, and `desktop:check` and `tools/shot.ts` exit non-zero on them. Shaders are still not compiled in CI. |

## Found since the audit

- **A25 🟠 C — Bodies are grenade posts "taller than any throw".** A drone's bomb let go over a soldier in the open goes
  off in mid-air on his "side" (measured 7.95 m up) and brings the drone down. **Fixed** in `fcb8632`
  (`tests/sim-body-tops.test.ts`): a body is as tall as its stance (the actor's `bodyTop`: 1.8 m standing, 1.2 m
  crouched); above it nothing is met, and what comes down on a body strikes its top and rolls off. Side effect: a
  throw arcs over a head a few metres away instead of bouncing off the body.

- **G12 🔴 C — Rain silences the desktop app** (the owner, 2026-10-02: "a sharp sound starts playing (for like 2
  seconds) and after that game almost produce no sound"). The app's browser (Chromium 152) plays one frame past the
  end of a looped buffer whose duration, taken back to frames, comes to more than its frames (the rain's texture:
  2.7 s at 48 kHz, 129600 / 48000 * 48000 = 129600.00000000001); a source that feeds a filter alone renders into the
  filter's own block, so the filter hears itself and runs away — full scale, then not a number, and the master's
  compressor never recovers: the world is silent until the page reloads (the interface's own audio context goes on).
  Chrome 145 (the shot harness) does not do it. **Fixed** in `f19637bf` (`tests/audio-buffers.test.ts`): every
  buffer the audio makes takes its length from `loopLength` (`src/audio/buffers.ts`), one that loops whole; measured
  in the app itself, muted, before and after. Found on the way: a weather once set is remembered, so the next match
  started in rain and died too. **The whole class is guarded since** (`track/audio-guard`): the engine notices a
  master chain that carries "not a number" or runs away and rebuilds it (`src/audio/guard.ts`), and
  `bun run desktop:sound` meters the app's own sound over a scripted minute (with the old texture: caught, healed).
- **L1 🟠 C — The screen's own window could not be brought back** (the owner, 2026-10-02). In fullscreen mode the
  window minimizes when it loses the focus; brought back with Alt+Tab, Windows restores it, gives it the keyboard and
  says "blur" on the way, and it minimized again every time. **Fixed** in `c81e377b`
  (`tests/desktop-bridge.test.ts`): it steps aside 250 ms after the focus went, and only if it has not come back.
  Measured in a copy of the app with its window's events logged (they go into the app's log since).

---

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
