# Sim track — part 1: movement feel and gunplay (M2 / M3)

Pure, deterministic gameplay in `src/sim/` for PLAN §4 "Movement" and "Weapons": the fire / reload / switch state
machine, spread and recoil, hitscan, damage and death, drops and pickups, racks, respawn and training dummies. Built
test-first. Part 2 (grenades, LOS, bots) plugs into the hooks listed at the end.

## Modules

| File | What |
| --- | --- |
| `context.ts` | `SimContext` (`state`, `map`, `emit`): what gameplay modules get. `Sim` implements it |
| `soldiers.ts` | Movement: `steer()` adds counter-strafe braking (below); `activeWeapon`, `maxSpeed`, `placeAtSpawn` as before |
| `loadout.ts` | `heldItem`, `ownsSlot`, `bestSlot`, `hasGrenades`, `setScope`, `resetLoadout` (the spawn loadout) |
| `weapons.ts` | `stepWeapons(ctx, soldier, cmd)`: once per tick per living soldier, after movement. Order: timers, switching, E / G, reload, trigger, recovery |
| `switching.ts` | Keys 1–4, wheel (Next / Prev), Q (Last), 4 again cycles HE, flash, smoke. `equip()` raises a weapon (draw time) |
| `reload.ts` | Magazine and shell-by-shell reloads, keyframes, `stageDuration`, `isReloading`, `canReload`, `cancelReload` |
| `spread.ts` | `spreadCone(s)` (what the crosshair shows), `movingFactor`, `recoilAt`, `shotDirections`, recovery |
| `firing.ts` | One trigger pull: `shot`, then per bullet or pellet `whizz`, `bullet`, then `impact` or `hit`. `targetsFor()` |
| `melee.ts` | The knife: slash (Fire, 45) and stab (Alt, 65) in a ±0.7 rad arc, reach 1.1 m plus the body's radius, walls block |
| `hitscan.ts` | `traceTiles` (DDA; corner rule), `rayCircle`, `traceRay` (walls, then the nearest body), `nearMisses` |
| `damage.ts` | `falloffDamage`, `absorbArmour`, `damageTarget` / `damageSoldier`, death (score, respawn clock, drop) |
| `dummies.ts` | `createDummies`, `damageDummy`, `stepDummies` (down 3 s, heal after 2.5 s idle) |
| `drops.ts` | Death drops, G (drop), E (pickup / swap), racks (`createRacks`, refill), loose-weapon physics, despawn and cap |
| `respawn.ts` | `stepDead`, `respawn`, `teamSpawns`, `MIN_DEAD_TIME` |

`sim.ts` now calls `stepWeapons` after movement for each living soldier, `stepDead` for dead ones, then `stepDrops`
and `stepDummies`. It builds dummies and racks in `populate()` (constructor and `reset()`), and `reset()` keeps each
soldier's spawn primary.

## Behaviour

**Movement.** Run speed comes from the weapon in hand (`WeaponDef.runSpeed`): knife 5.0, sidearm 4.9, carbine 4.7,
scattergun 4.6, longshot 4.4 m/s; walking is half. Acceleration is 40 m/s². Releasing the keys brakes at 52 m/s²
(stops from a run in 6 ticks). While a key is held, the parts of the velocity that do not go where the input points
brake at 52 m/s² before the 40 m/s² acceleration applies: sideways drift, backwards motion, and speed above the
target (run to walk). Counter-strafing therefore stops in 4 ticks, faster than letting go.

**Trigger.** `auto` (carbine) and `pump` (scattergun) fire while Fire is held; `semi` (sidearm) and `bolt`
(longshot) need a fresh press. A press held through a draw or a reload is spent. Held auto fire carries the
cooldown's remainder, so 600 rpm is exact on average (single gaps are 6 or 7 ticks). Otherwise a shot waits a whole
cycle, so the sidearm can never beat 400 rpm. An empty trigger pull emits `dryfire` and starts a reload if there is
anything to load; with nothing to load it clicks on each press.

**Reloads.** Magazine reloads emit `reload` keyframes as each stage begins: `start` (0), `magOut` (0.15 T), `magIn`
(0.6 T), `bolt` (0.8 T), then `done` (T). The rounds move at `done`. Shell reloads (scattergun) emit `start`, wait
0.25 s, then emit one `shell` per shell every 0.5 s as it goes in, then `bolt` (pump, 0.3 s), then `done`. A fresh
trigger press with a shell in the tube interrupts the reload (`cancel`) and fires. Switching weapons, picking up,
dropping and dying also cancel. `stageDuration(def, stage)` gives the rig its timings. Infinite ammo
(`rules.infiniteAmmo`, the sandbox default) never spends the reserve; you still reload.

**Switching.** Every switch emits `switch` with the draw time (carbine 0.9, scattergun 0.9, longshot 1.1, sidearm
0.4, knife 0.3, grenades 0.45 s). The wheel skips empty slots and wraps. Q goes to `lastSlot`. The grenade slot
counts as owned while any grenade is carried, and always with infinite ammo. A switch cancels the reload, drops the
scope and resets the burst, spread and fire cooldown.

**Accuracy.**
- Each shot's direction is `aim + recoilAt(def, burst) + recoilJitter × shotJitter(...)`, and then a random offset
  inside the spread cone.
- The cone half-angle is the base spread (`spread.scoped` while scoped; 0 for the longshot), plus
  `spread.moving × movingFactor(speed)`, plus `Soldier.spread`.
- `movingFactor` is 0 up to 55 % of run speed, so standing and walking are accurate, and rises linearly to 1 at a
  full run.
- `Soldier.spread` grows by `perShot` per shot up to `max`. It recovers at `recovery` rad/s only while the gun is not
  cycling, so sustained fire never recovers.
- A burst ends, and the pattern restarts, once the trigger has rested for one cycle plus 0.15 s (0.25 s for the
  carbine).
- Long bursts loop the last 4 entries of the pattern.
- Single bullets use a triangular distribution. The 12 pellets are spread evenly across the cone, each jittered
  within its own slice.
- All shot randomness is `shotJitter(soldierId, shotIndex, salt)`, so a shot depends only on who fired it and how
  many shots they had fired before.

**Hitscan.**
- Rays start at the soldier's centre at `AIM_HEIGHT` and walk the tile grid. Every solid blocks bullets, and outside
  the map counts as solid.
- Corner rule: a ray through the exact point where tiles meet is blocked if either side tile, or the diagonal one, is
  solid, so nothing slips between two blocks that touch only at a corner.
- Bodies are circles. The nearest body in front of the wall takes the bullet, and there is no penetration.
- Bullets pass through teammates unless `rules.friendlyFire` is on.
- A bullet that reaches its range ends on the floor: `bullet.end = "floor"` and a floor `impact` with normal
  (0, 0, 1).
- The `shot` muzzle is 0.55 m out along the aim (pulled in when a wall is closer). Each `bullet` starts at that
  distance along its own ray, so a tracer draws exactly the path that was traced.
- A living soldier (not the shooter, not the one hit) whose centre the path passes within 1 m of gets one `whizz` per
  shot.
- Wall impacts carry the wall surface, the face normal, and `z = min(AIM_HEIGHT, height − 0.1)`. `ricochet` is true
  when the hit is glancing (|cos| < 0.35).

**Damage and death.**
- `damage × falloff^(distance / 10)`, rounded, at least 1.
- Armour takes ⌊damage / 2⌋ while it lasts. `hit.damage` is what the hp lost, and `hit.armourDamage` is what the
  armour took.
- God mode spares humans only. The hit is still emitted, with damage 0.
- On death, the soldier's reload is cancelled and the scope dropped, then `death` is emitted (killer, source =
  weapon, the direction of the killing blow). Kills count for enemies only.
- Also on death: `respawnTimer` is set to `respawnDelay` (3 s) or `botRespawnDelay` (4 s), and the gun in hand (else
  primary, else sidearm) flies loose along the killing blow (`drop`). The dead soldier's slot is emptied.
- Respawn happens at the next team spawn, healed, with the spawn loadout and armour if `rules.armour`. Space works
  after 0.5 s dead.

**Drops and racks.**
- Loose weapons tumble with gravity, one floor bounce and sliding friction, and collide with tiles and prop circles.
  They settle in about 1 s and vanish after 90 s. At most 32 lie around at once; the oldest goes first.
- E picks up the nearest weapon within 1.2 m (loose ones once landed). What was in that slot is dropped (a swap), and
  the picked-up weapon is raised with its draw time.
- Racks (`R` props; the gun from `PropPlacement.weapon`, else longshot, scattergun, carbine in turn) keep their gun in
  `drops` with `fromRack`. Taking it gives a full weapon, and the rack refills after 10 s (`state.racks`).
- G (`BUTTON.Drop`) tosses the gun in hand forward.

**Dummies.** They take hits like an unarmoured soldier. Each `hit` carries damage, hp left and `distance` (for damage
numbers), and reports the full blow even when it is more than the hp left. At 0 hp a dummy falls (`death`,
`victimKind: "dummy"`), no longer blocks or takes bullets, and stands back up after 3 s (`dummyReset`). It heals to
full after 2.5 s without a hit. Dummy kills do not score.

## Contract changes (all appends)

- `state.ts`:
  - `Soldier.sinceShot` (seconds since the last shot or swing, capped at 10) and `Soldier.spawnPrimary`.
  - `SimState.racks: RackState[]`.
  - `SimRules.friendlyFire` (false) and `SimRules.botRespawnDelay` (4).
  - `SINCE_SHOT_CAP`.
  - The `ReloadStage` comment now states the semantics: the stage in progress.
- `events.ts`: `shot.tracer?`, `shot.spread?`, `hit.distance?`, `pickup.fromRack?`.
- `weapons-data.ts`: `WeaponDef.recoilJitter`, `spread.scoped?` (longshot 0) and `altRpm?` (knife stab, 60).

## For other tracks

- **HUD (ui)**:
  - `spreadCone(soldier)` gives the crosshair size in radians; project it at the aim distance.
  - Ammo is `heldItem(s)`; reserve is infinite when `rules.infiniteAmmo`.
  - The kill feed comes from `death` (killer, source, victim).
  - Hit markers come from `hit` where `attackerId` is the local soldier.
  - Damage numbers come from `hit.damage` and `hit.distance`.
  - `isReloading(s)` tells whether a reload is running.
  - **BUTTON.Drop has no key yet**: bind one (G) in `core/input.ts` and `client/controls.ts`.
- **Soldier rig**:
  - `switch` (with `drawTime`) and `s.drawTimer` drive the lower / raise.
  - `reload` keyframes with `stageDuration(def, stage)`, and `s.reloadStage` / `s.reloadTimer`, drive the reload.
  - `shot.burst` and `s.recoil` / `s.sinceShot` give the kick; `melee.heavy` distinguishes slash and stab.
  - `death.angle` gives the direction of the fall.
- **Effects and audio**:
  - `shot`: muzzle point, tracer flag and spread.
  - `bullet`: tracer segment and `end`.
  - `impact`: surface, normal and `ricochet`.
  - `hit` and `death`, plus `whizz` for the listener.
  - `dryfire`, `reload` stages, `drop` / `pickup`.
  - `drops[]` holds the loose and racked weapons to draw (`fromRack` ones sit on the rack at z 0.9).
  - A loose drop's `rot` and `spin` tumble it.
- **Camera**: `s.scope` (0, 1, 2) for the scope push; the recoil kick comes from `shot`.

## Hooks for part 2 (grenades, LOS, bots)

- `weapons.ts`, `stepWeapons`: the `def.mode === "throw"` branch is where `grenades.ts` goes (hold, `pin`, release,
  `throw`; `s.grenadeHold`). Switching already handles slot 4 and the kind cycle; `hasGrenades` honours infinite
  ammo.
- `damageTarget(ctx, target, info)` for HE damage. `traceTiles` for walls blocking blasts and for LOS.
  `targetsFor(ctx, soldier)` lists what can be hit.
- Bots build commands inside the sim; `stepWeapons` treats them like players. `botRespawnDelay` is in the rules.

## Tuning knobs

`WEAPONS` (rates, spreads, patterns, jitter, falloff, draw and run speeds), `MOVE` (accel, friction, walk factor),
`ACCURATE_SPEED_FRACTION` and `BURST_RESET_EXTRA` (spread), `MAG_STAGES` / `SHELL_START` / `SHELL_PUMP` (reload),
`MUZZLE_DISTANCE` / `WHIZZ_RADIUS` / `RICOCHET_COS` (firing), `MELEE_ARC`, `ARMOUR_ABSORB`, `PICKUP_RADIUS` /
`RACK_RESPAWN` / `DROP_LIFETIME` / `MAX_DROPS` (drops), `DUMMY_DOWN_TIME` / `DUMMY_HEAL_DELAY`, `MIN_DEAD_TIME`.

## Tests

`tests/sim-*.test.ts` (shared helpers in `tests/sim-fixtures.ts`, a 50 × 9 range with a rack and optional dummies):

| File | Covers |
| --- | --- |
| `sim-hitscan` | DDA faces and normals, range, outside the map, corners, the diagonal gap at 41 angles, ray–circle, nearest body wins, whizz geometry |
| `sim-weapons` | 600 / 400 / 70 / 40 rpm, semi and bolt presses, tracers, reload times and keyframes, no-reload cases, shell by shell plus interrupt, dry fire, infinite ammo, draw times, wheel and Q impulses, empty slot skipping, grenade cycle, reload cancel, scope |
| `sim-accuracy` | Pattern plus jitter per shot, tail loop, reproducibility across sims and other shooters, burst reset, spread growth, cap and recovery, sidearm spam penalty, moving factor, bullets inside the cone, scoped longshot, pellet fan |
| `sim-movement` | Run speeds by weapon, walk, 40 m/s², stop, counter-strafe, turning |
| `sim-damage` | Falloff, armour split, hit fields, god mode, friendly fire, death and score, death drop settling, E pickup and swap, reach, rack refill, G drop, respawn timing and loadout, Space, bot delay, dead soldiers inert |
| `sim-combat` | Dummy hits, falls, reset and heal; wall impact and bullet; whizz; knife slash and stab, misses, rates, wall strike |
| `sim-gunplay-determinism` | 30 s of scripted 2 v 2 gunplay: identical hashes and event logs every tick, JSON round trip, `reset()` equals a fresh sim, replay reproduces every event |

Coverage of the new sim modules is 94–100 % of lines.

Shot scenario: `bun tools/shot.ts gunplay <outDir>`:
1. Fires a carbine at the test-yard dummy until it falls.
2. Kills the bot and picks up its Longshot.
3. Scopes, fires and reloads.
4. Waits for the bot to respawn.

It logs the events and fails the run if any step does not happen.

## Open issues

- Armour halves even the Longshot's 110, so an armoured soldier survives one sniper hit. If that feels wrong, add a
  per-weapon armour penetration.
- There are no headshots (top-down); `headshot` is always false.
- The armour rule applies at spawn. Toggling it does not re-armour living soldiers.
- Determinism holds within one JS engine. `Math.sin`, `Math.cos`, `Math.pow` and `Math.atan2` may differ in the last
  bit between engines, which matters once a server (JSC) and browsers (V8) must agree; snapshots or reconciliation
  will cover it.
- Pellets report one `hit` each (up to 12 per shot); the HUD may merge them per tick.
