# Sim track — movement, gunplay, grenades, line of sight and bots (M2–M5)

Pure, deterministic gameplay in `src/sim/`, built test-first.

> **Superseded in part by the feedback round** ([feedback.md](feedback.md)): one grenade throw aimed at the cursor
> (no lob; `THROW` and `throwLaunch` now live in `grenade-throw.ts`), bots see only a player's screen and are blinded
> by flashbangs, bullets and blasts carve smoke, and HE blasts shove weapons and grenades.
>
> **And by the heights round** ([heights.md](heights.md)): one 2.5D line rule (`traceLine`) — a solid blocks a line
> only below its top — so bullets, the knife and bots' sight pass over crates, sandbags and low walls. The
> "sandbox rule" (every solid blocks bullets and sight) below is retired.

- **Part 1** (PLAN §4 "Movement" and "Weapons"): the fire / reload / switch state machine, spread and recoil, hitscan,
  damage and death, drops and pickups, racks, respawn and training dummies.
- **Part 2** (PLAN §4 "Grenades" and "Targets and bots", §3 "Line of sight"): 2.5D grenade physics with a predicted
  arc, HE / flashbang / smoke, line of sight through walls and smoke, and bots that think inside the sim.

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
| `melee.ts` | The knife: slash (Fire, 45) and stab (Alt, 65) in a ±0.7 rad arc, reach 1.1 m plus the body's radius, walls block (the blade swings level at `KNIFE_HEIGHT`, over low solids) |
| `hitscan.ts` | `traceTiles` (DDA; corner rule), **`traceLine`** (the one 2.5D line rule, on `traceTiles`), `rayCircle`, `traceRay` (level at `AIM_HEIGHT` by `traceLine`, then the nearest body), `nearMisses` |
| `damage.ts` | `falloffDamage`, `absorbArmour`, `damageTarget` / `damageSoldier`, death (score, respawn clock, drop) |
| `dummies.ts` | `createDummies`, `damageDummy`, `stepDummies` (down 3 s, heal after 2.5 s idle) |
| `drops.ts` | Death drops, G (drop), E (pickup / swap), racks (`createRacks`, refill), loose-weapon physics, despawn and cap |
| `respawn.ts` | `stepDead`, `respawn` (a bot comes back with a fresh brain), `teamSpawns`, `MIN_DEAD_TIME` |
| `grenade-physics.ts` | Part 2. `GRENADE`, `THROW`, `ROLL_FRICTION`; `stepGrenadeBody` (exact 2.5D flight, 4 sub-steps; props and bodies too), `throwLaunch`, `predictArc`, `isAudible` |
| `grenade-posts.ts` | Review. Round things grenades bounce off: `Post` (upright cylinder), `PROP_TOP`, `PROP_SURFACE`, `propPosts` (→ `GameMap.posts`), `bodyPost`, the exact rim crossing (`rimState`) |
| `grenades.ts` | Part 2. `stepGrenadeHand` (pin, hold, release; called by `stepWeapons` for slot 4), `throwGrenade`, `stepGrenades` (fly, fuse, go off; blindness fades; clouds age). `FUSE`, `PIN_TIME`, `THROW_TIME`, `REDRAW_TIME`. Re-exports `predictArc` / `throwLaunch` |
| `blast.ts` | Part 2. `explodeHe`, `popFlash`, `popSmoke`, `stepSmokes`, `decayBlind`; `heDamageAt`, `flashAmount`; `HE`, `FLASH`, `SMOKE_RADIUS`, `SMOKE_DURATION`, `MAX_SMOKES` |
| `los.ts` | Part 2. `lineOfSight` (the line rule between two heights, plus smoke), `soldiersSee` (eye to eye), `clearLine` (the line rule), `tilesClear` (along the floor: reach), `smokeClear` / `smokeChord` |
| `bot-senses.ts` | Part 2. `visibleEnemy` (sight, `soldiersSee`), `hearEvent` (hearing, fed by `Sim.emit`), `investigate`; `SENSES` |
| `bot-nav.ts` | Part 2. `navigate` (A* path, shortcuts), `patrolPoints`, `botGrid`, `walkClear`, `unstick`; `NAV` |
| `bots.ts` | Part 2. `botCommands(ctx, given)`: a Command per thinking bot; the patrol / engage / search machine; `BOT` |

**Tick order** (`Sim.step`): bots without an external command think (from the state the last tick left) →
for each soldier in roster order: movement, flashlight, `stepWeapons` (grenades in hand included), or `stepDead` →
`stepDrops` → `stepDummies` → `stepGrenades` (blindness fades, grenades fly and go off, smoke clouds age). `Sim.emit`
also passes every event to `hearEvent`, so bots hear things the moment they happen. `populate()` (constructor and
`reset()`) builds dummies and racks; `reset()` keeps each soldier's spawn primary.

## Part 1 behaviour

**Movement.** Run speed comes from the weapon in hand (`WeaponDef.runSpeed`): knife 5.0, sidearm 4.9, carbine 4.7,
scattergun 4.6, longshot 4.4 m/s; walking is half. Acceleration is 40 m/s². Releasing the keys brakes at 52 m/s²
(stops from a run in 6 ticks). While a key is held, the parts of the velocity that do not go where the input points
brake at 52 m/s² before the 40 m/s² acceleration applies: sideways drift, backwards motion, and speed above the
target (run to walk). Counter-strafing therefore stops in 4 ticks, faster than letting go.

**Trigger.** `auto` (carbine) and `pump` (scattergun) fire while Fire is held; `semi` (sidearm) and `bolt`
(longshot) need a fresh press. A press held through a draw or a reload is spent. A press made while the gun cycles
is kept (`Soldier.triggerArmed`, fix round) and fires the moment the cycle ends, if Fire is still held or was let go
only in the cycle's last `TRIGGER_BUFFER` (0.15 s: all of the sidearm's), so clicking faster never fires slower
(CS-style); one round per press all the same. Held auto fire carries the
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
0.4, knife 0.3, grenades 0.45 s). The wheel skips empty slots and wraps. Q goes to `lastSlot`; when the slot left
was just emptied (G, the last counted grenade) it keeps the one before it, else the knife (fix round). The grenade slot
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
  cycling, so sustained fire never recovers — except a bolt-action, which settles while the bolt is worked (a scoped,
  still Longshot is perfect on every shot).
- A burst ends, and the pattern restarts, once the trigger has rested for one cycle plus 0.15 s (0.25 s for the
  carbine).
- Long bursts loop the last 4 entries of the pattern, never its first (the Sidearm's four-shot pattern loops its last
  three, so a spam no longer snaps back to the crosshair every fifth round).
- Single bullets use a triangular distribution. The 12 pellets are spread evenly across the cone, each jittered
  within its own slice.
- All shot randomness is `shotJitter(soldierId, shotIndex, salt)`, so a shot depends only on who fired it and how
  many shots they had fired before.

**Hitscan.**
- Rays start at the soldier's centre at `AIM_HEIGHT` and fly level through the tile grid under the one line rule
  (`traceLine`, [heights.md](heights.md)): a solid stops a bullet only where the bullet is below its top. At 1.2 m
  they pass over crates, sandbags and low walls (0.95 m) and stop at walls (2.2 m) and tall blocks (3 m); outside the
  map counts as solid.
- Corner rule: a ray through the exact point where tiles meet is blocked if either side tile, or the diagonal one,
  blocks it, so nothing slips between two walls that touch only at a corner (two low blocks touching at a corner are
  flown over like any low block).
- Bodies are circles. The nearest body in front of the wall takes the bullet, and there is no penetration.
- Bullets pass through teammates unless `rules.friendlyFire` is on.
- A bullet that reaches its range ends on the ground under it: `bullet.end = "floor"` and an `impact` with normal
  (0, 0, 1) at the floor (z 0, its surface), or on the top of a low block it was passing over (z = the top, the
  block's surface).
- The `shot` muzzle is 0.55 m out along the aim (pulled in when a wall is closer; a low block in front does not).
  Each `bullet` starts at that distance along its own ray, so a tracer draws exactly the path that was traced.
- A living soldier (not the shooter, not the one hit) whose centre the path passes within 1 m of gets one `whizz` per
  shot.
- Wall impacts carry the wall surface, the face normal, and the bullet's height there (`AIM_HEIGHT`, always below
  the top it struck). `ricochet` is true when the hit is glancing (|cos| < 0.35). A line that comes down into a low
  block would strike its top (`nz` 1, z = the top); level bullets never do.

**Damage and death.**
- `damage × falloff^((distance − falloffStart) / 10)`, rounded, at least 1: full damage within `falloffStart` (0 but
  for the Scattergun: 4 m, where all twelve pellets of a still shot land, 9 × 12 = 108, a kill; then falloff 0.35 per
  10 m, so two pumps at 5–6 m and next to nothing from 13 m; `tests/sim-feel.test.ts`).
- Armour takes ⌊damage / 2⌋ while it lasts. `hit.damage` is what the hp lost, and `hit.armourDamage` is what the
  armour took.
- God mode spares humans only. The hit is still emitted, with damage 0.
- On death, the soldier's reload is cancelled and the scope dropped, then `death` is emitted (killer, source =
  weapon, the direction of the killing blow). Kills count for enemies only.
- Also on death: `respawnTimer` is set to `respawnDelay` (3 s) or `botRespawnDelay` (4 s), and the gun in hand (else
  primary, else sidearm) flies loose along the killing blow (`drop`). The dead soldier's slot is emptied.
- Respawn happens at the next team spawn no living body holds (`spawnSpot`; `addSoldier` too), healed, with the
  spawn loadout and armour if `rules.armour`. With more soldiers than points (8 a side on Dust Yard's 5), the rest
  take the first free spot on two rings round the points (0.75 and 1.5 m, eight directions), clear of walls, props
  and bodies; two circles on exactly one spot are pushed apart along +x (`resolveCircles`). Space works after 0.5 s
  dead. `tests/sim-spawns.test.ts`.

**Drops and racks.**
- Loose weapons tumble with gravity, one floor bounce and sliding friction, and collide with tiles and prop circles.
  They settle in about 1 s and vanish after 90 s. At most 32 lie around at once; the oldest goes first.
- E picks up the nearest weapon within 1.2 m (loose ones once landed) with a clear line to it (never through the corner
  where two blocks touch). What was in that slot is dropped (a swap), and
  the picked-up weapon is raised with its draw time.
- Racks (`R` props; the gun from `PropPlacement.weapon`, else longshot, scattergun, carbine in turn) keep their gun in
  `drops` with `fromRack`. Taking it gives a full weapon, and the rack refills after 10 s (`state.racks`).
- G (`BUTTON.Drop`) tosses the gun in hand forward.

**Dummies.** They take hits like an unarmoured soldier. Each `hit` carries damage, hp left and `distance` (for damage
numbers), and reports the full blow even when it is more than the hp left. At 0 hp a dummy falls (`death`,
`victimKind: "dummy"`), no longer blocks or takes bullets, and stands back up after 3 s (`dummyReset`). It heals to
full after 2.5 s without a hit. Dummy kills do not score.

## Part 2 behaviour

### Grenades in hand (`grenades.ts`)

- **Pin, aim, throw.** With slot 4 up and the grenade drawn, Fire or Alt pulls the pin (`pin`; `grenadeHold` 1 =
  full throw, 2 = lob; `actionTimer` = PIN_TIME 0.2 s to arm). Holding keeps it in hand (no cooking: the fuse starts
  at the throw). Letting go of that button throws (`throw`) — at once if armed, else as soon as the pin is out, so a
  tap throws too. Switching away, a pickup or dying puts the pin back (`equip` / death reset `grenadeHold`).
- **Launch** (`throwLaunch`): from the soldier's centre (never inside a wall), along the aim, plus the thrower's own
  velocity (`THROW.inherit` 1). Full throw 14 m/s at 18° from 1.2 m; lob 7 m/s at 35° from 1.0 m. Released at chest
  height, a full throw peaks at 2.16 m: over crates and low walls, never over a 2.2 m wall, so grenades bank off walls.
  `Command.aimDist` does not scale the throw (fixed arcs are easier to predict).
- **Afterwards**: `actionTimer` = THROW_TIME 0.35 s (the swing). With grenades left of that kind the next one is in
  hand after REDRAW_TIME 0.6 s (`drawTimer`, no `switch` event); after the last of a kind the next kind comes up
  (`switch` 3 → 3); after the last grenade, the weapon held before (`lastSlot`, else the best). Infinite ammo (the
  sandbox default) never uses one up; counted grenades go down by one per throw.

### Grenade physics (`grenade-physics.ts`)

- A body (x, y, z = height of its lowest point, velocity) under gravity 9.8 m/s², 4 sub-steps per tick. Each sub-step
  is solved **exactly**, event by event: it flies its true parabola to the first of (a) crossing into another tile,
  (b) reaching the ground of its tile, (c) reaching a covered tile's roof (2.2 m), responds, and flies on. Nothing is
  sampled, so no speed tunnels through a wall or slips between blocks that touch at a corner (tested at 60 m/s).
- It is a ball of radius 0.06 m: after each sub-step it is pushed out of any wall it overlaps, bouncing off the normal
  from the closest point (rounded block tips). Slow grenades meet walls this way; fast ones are caught by (a).
- A tile blocks where the body is below the tile's top, above a covered tile's roof, or off the map. So a grenade
  flies over crates and low walls, lands on their tops (ground = the top), rolls off their edges, and bounces off a
  covered strip's roof and its roof edge.
- **Wall bounce**: normal speed × −0.5 (`wallRestitution`), sliding speed × 0.85 (1 − `wallFriction`), vertical speed
  untouched. Out angle: tan(out) = 1.7 tan(in). At an exact corner the hitscan's corner rule gives the normal.
- **Floor bounce**: vertical speed × 0.35 (`floorRestitution`); sliding speed loses Coulomb friction,
  0.45 × (1 + e) × impact speed, never reversing. Below 1 m/s it stops hopping and **rolls**, slowing by
  `ROLL_FRICTION` of the surface (sand 8, earth 6.5, wood 5, stone 4.5, metal 3.5 m/s²) until it **rests**
  (`resting`, then never moved). A solid's top counts as its own material (a crate top is wood).
- **Round props and bodies** (`grenade-posts.ts`, added in the review) are upright cylinders ("posts"), solved the
  same exact way: (d) the grenade's centre reaching a post's rim (its radius + 0.06 m). Below the post's top that is a
  wall bounce off its side, with the post's surface; above it the grenade flies over, lands on the top (ground = the
  top) and rolls off the rim. Props: the circles bodies walk round (`PROP_INFO.block × scale`), tops `PROP_TOP`
  (barrel 1.0, well 0.9, rack 1.6 m × scale; palms and floodlights are taller than any throw), surfaces
  `PROP_SURFACE` (barrel and floodlight metal, palm and rack wood, well stone); they are `GameMap.posts`. Bodies (living
  soldiers: flesh; standing dummies: cloth) are passed in by `stepGrenades` each tick where they stand, taller than any
  throw. A body the grenade is inside of is ignored until the grenade is out: the thrower as it leaves the hand, a
  soldier who walks into a rolling grenade.
- `predictArc(map, launch, seconds)` runs the same code, so the arc is exactly the flight: `points` (the launch, then
  one per tick), `bounces` (audible contacts), `end`, `rested`. Props are in it; soldiers, who move, are not.

### What grenades do (`blast.ts`)

- **HE** (fuse 1.6 s): `explode` (radius 4.5), then every body whose nearest point is within 4.5 m takes
  `round(95 × (1 − reach / 4.5))`, if a 3D line from 0.2 m above the grenade to the body's torso (1.0 m) clears the
  height field (`clearLine`): walls stop it; a crate shields a blast on the floor behind it; a grenade on a crate top
  reaches over the block. It hurts the thrower, teammates only with friendly fire, and standing dummies. Damage goes
  through `damageTarget` (armour, god mode, `hit` with `distance`, deaths credited to the thrower, `source: "he"`).
- **Flashbang** (fuse 1.4 s): `flash`, then each living soldier with a clear 3D line from the flash to their eyes (1.6 m)
  and no dense smoke in between is blinded by `flashAmount(facing, distance)`: facing weight
  `1 − 0.9 × (1 − smoothstep(−0.3, 0.85, cos))` (0.1 facing away) times `1 − smoothstep(3, 20, distance)`. Below 0.03
  nothing happens. `blind` carries the amount and where it came from; `flashBlind` = max(old, amount), `flashHold` =
  amount × 1.8 s. Each tick the hold runs down, then the whiteout fades at 0.45 per second (a full flash lasts 4 s).
- **Smoke**: pops when the canister comes to rest, or 1.5 s after the throw at the latest (even still rolling). A cloud
  of radius 3.5 m, `duration` SMOKE_DURATION = 16.25 s, so it blocks sight until 15 s after it starts (it swells over
  2 s and thins over the last 2.5 s: `smokeExtent`). `smoke`, then `smokeEnd`. At most 16 clouds (the oldest ends).
  The canister leaves `state.grenades` when the cloud starts: draw it at the cloud's centre.
- **Events**: `bounce` for each contact at 0.4 m/s or harder (surface, normal, speed; `Grenade.bounces` counts them),
  `rest` once when it stops.

### Line of sight (`los.ts`)

- **The line rule** (heights round, [heights.md](heights.md)): every line — bullets, the knife, sight, blasts — is
  `traceLine`: a solid tile blocks it only where the line is below the tile's top. The old sandbox rule (every solid
  blocks bullets and sight) is retired.
- **Sight** (`lineOfSight(map, smokes, a, b, az, bz)`): the line between two heights, plus smoke: a cloud at density
  0.5 or more (`SMOKE_BLOCKS_SIGHT`) hides what lies more than 0.75 m (`SMOKE_SEE_DEPTH`) into it along the line, so
  two soldiers close together inside a cloud still see each other. Soldiers see each other eye to eye
  (`soldiersSee`: `EYE_HEIGHT` both ends, so it is mutual) — over low solids, as their bullets fly — so a bot sees,
  and shoots, a player across a low wall, and never through a wall. The default heights (0, 0) run along the floor,
  where every solid blocks. The fog of war asks from the eye to each thing's own height (`Visibility.canSee(x, y, z)`)
  and sees soldiers by `soldiersSee` (`canSeeSoldier`): [heights.md](heights.md).
- **Blasts, flashes and sound** (`clearLine`, and `lineOfSight` from the flash to the eyes): a 3D segment through the
  height field. All follow the hitscan corner rule and are symmetric (tested).

### Bots (`bots.ts`, `bot-senses.ts`, `bot-nav.ts`)

- **Inside the sim**: each tick, before anyone moves, every living bot that was not given a command turns its brain
  (`Soldier.bot`, in the state) into a Command; the soldiers then run as usual. A command given to a bot drives it
  instead (tests, replays). `rules.botsAi` off: bots stand still. `rules.botsFire` off: they aim and track, never fire.
- **Senses**: sight — enemies within 40 m, in a ±1.9 rad field of view (or within 3 m, or the one it is fighting), in
  line of sight, while `flashBlind` < 0.5. Hearing (through walls) — enemy gunfire within 30 m, running footsteps within
  9 m (walking is silent), explosions within 40 m, and a blow from an enemy (it looks back along the blow; bullets
  carry the exact distance). A bot that is not fighting goes to `search` there.
- **patrol**: a random patrol point (the map's waypoints, then its spawns; not the one it stands at or last headed for),
  an A* path over `botGrid` (floor minus tiles taken by blocking props), shortcuts where a body fits straight through
  (`walkClear`), facing where it walks.
- **engage**: reaction 0.25–0.4 s (0.25–0.3 s on a target lost less than 2 s ago), frozen and turning meanwhile; turning at
  6 rad/s; aim error 0.14 rad on first sight (0.05 on a quick re-sight) shrinking at 1.6/s to 0.012 while the target
  stays in sight, swaying slowly either side. Bursts (carbine 3–6, sidearm 2–3, scattergun and Longshot 1): it stops
  first and shoots only below 55 % of run speed (counter-strafe), pauses 0.3–0.7 s, strafes between bursts (0.35–0.8 s
  legs), closes in beyond its weapon's range (carbine 22, sidearm 14, scattergun 4 — its one-shot range —, Longshot 45 m), backs off inside
  2.5 m. Semi-automatic and bolt guns are pressed afresh each shot. Reloads when empty; scopes the Longshot. Knife only:
  closes in and slashes.
- **search**: path to where the enemy was last seen or heard, look round for 1.5 s, give up after 7 s (or when there is
  no path) and patrol. A target that died sends it straight back to patrol.
- **Unstuck**: trying to move without 0.35 m of progress for 0.9 s → a 0.5 s sidestep (half back, half to a random
  side), a fresh path, and the strafe flips. With a body in front it acts after 0.4 s and gives way for 1 s: straight
  back the way it was heading if a body has room there, else the nearest turn (45°, 90°, 135°, away from the body first)
  that has room and does not lead toward it (at a corridor's elbow, back along the other leg). Right of way: a bot
  pinned against a pushing bot of higher id keeps going for up to 2 s. Stuck 3 times on the way to one goal: the goal
  is given up.
- **Life**: they die, drop their gun and respawn after `rules.botRespawnDelay` (4 s) with a fresh brain; teams as
  soldiers. Out of a fight they reload below 40 % of the magazine and pick their best gun with ammo.

## Contract changes (all appends)

Review:

- `state.ts`: `BotBrain.stuckCount` (times stuck on the way to the current goal).
- `game-map.ts`: `GameMap.posts` (the blocking props as grenade posts). `grenade-physics.ts`: `PhysicsMap.posts?`
  (optional) and an optional `bodies` argument to `stepGrenadeBody` (after `contacts`). New module `grenade-posts.ts`.
- `bots.ts`: `BOT.reactAgain` ([0.25, 0.3] s); `bot-nav.ts`: `NAV.yieldRoom`.
- Behaviour: grenades bounce off soldiers, dummies and round props; a soldier killed this tick by someone earlier in
  the roster starts the respawn clock next tick (every respawn takes exactly the delay).

Part 2:

- `state.ts`: `BotBrain.goalX/goalY` (path goal, −1 = none), `anchorX/anchorY/stuckTimer` (stuck check),
  `dodgeTimer/dodgeX/dodgeY` (sidestep); `createBotBrain()` fills them.
- No new events or fields: part 2 fills the events M0 declared (`pin`, `throw`, `bounce`, `rest`, `explode`, `flash`,
  `blind`, `smoke`, `smokeEnd`) and the state M0 declared (`grenades`, `smokes`, `flashBlind`, `flashHold`,
  `grenadeHold`, the bot brain).
- `Sim.step` now runs bots and grenades; `Sim.emit` feeds bot hearing; `stepWeapons` handles `mode === "throw"`.
- Behaviour change: **bots think for themselves** when `rules.botsAi` is on (the default). `tests/sim.test.ts` now
  switches the AI off where it wants an idle bot.

Part 1:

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
- **Camera**: `s.scope` (0, 1, 2) for the scope push; the recoil kick comes from `shot`; shake from `explode` by
  distance.
- **Grenades (effects, soldier, ui, audio)**:
  - Draw `state.grenades`: position (x, y), `z` is the height of its lowest point (centre it at `z + GRENADE.radius`),
    `spin` (tumbling in the air, rolling on the ground), interpolated by id (already captured).
  - The arc while a grenade is held: `predictArc(sim.map, throwLaunch(s, s.grenadeHold === 2), FUSE[s.grenadeKind])`
    from `sim/grenades.ts` (dots at `points`, marks at `bounces`, the landing at `end`). Before the pin is out, show the
    full throw's arc if you like; the lob is `throwLaunch(s, true)`.
  - Rig: `pin` (pin pulled, arm cocked; `s.grenadeHold` 1 full / 2 lob), `throw` (the swing, `s.actionTimer`), the next
    grenade raised over `s.drawTimer`.
  - `bounce` (surface, normal, speed: clack, sparks, dust), `rest`, `explode` (fireball, shock ring, scorch, light,
    `radius`), `flash` (white light), `blind` for the local soldier's whiteout — or read `s.flashBlind` (0..1) every
    frame, which holds and fades by itself — `smoke` / `smokeEnd` with `smokeExtent(cloud)` for the cloud; the
    canister is gone from `grenades` once the cloud starts.
  - HUD: grenade counts are `s.grenades` (infinite when `rules.infiniteAmmo`).
- **Fog of war (world+light, M6)**: `lineOfSight(sim.map, sim.state.smokes, eyeX, eyeY, x, y)` is the sim's sight rule
  (walls and dense smoke); `Visibility.canSee()` can call it.
- **Bots (ui panel, debug)**: add with `sim.addSoldier({ name, team, isBot: true, primary? })`, remove with
  `removeSoldier(id)`; `rules.botsAi` / `rules.botsFire` are the panel's toggles. `s.bot` (read only) shows the mode,
  target, path and aim error for a debug overlay.
- **Heads-up for every track's scenarios**: with the AI on (the default setting), the test yard's "Viper" bot now
  patrols and shoots the player. A scenario that wants it still sets `__scrim.game.settings.botsAi = false` and calls
  `__scrim.game.applySettings()` (the sim scenarios do), or the lead may default bots off in `?manual`.

## Tuning knobs

Part 2: `GRENADE` (gravity, radius, restitutions, frictions, roll and quiet speeds), `ROLL_FRICTION`, `THROW`, `FUSE`,
`PIN_TIME` / `THROW_TIME` / `REDRAW_TIME`, `HE`, `FLASH`, `SMOKE_RADIUS` / `SMOKE_DURATION` / `MAX_SMOKES`,
`SMOKE_SEE_DEPTH`, `SENSES` (sight, field of view, hearing), `NAV` (arrival, shortcuts, stuck), `BOT` (reaction, turn
rate, aim error, bursts, pauses, strafes, ranges, search).

Part 1: `WEAPONS` (rates, spreads, patterns, jitter, falloff, draw and run speeds), `MOVE` (accel, friction, walk factor),
`ACCURATE_SPEED_FRACTION` and `BURST_RESET_EXTRA` (spread), `MAG_STAGES` / `SHELL_START` / `SHELL_PUMP` (reload),
`MUZZLE_DISTANCE` / `WHIZZ_RADIUS` / `RICOCHET_COS` (firing), `MELEE_ARC`, `ARMOUR_ABSORB`, `PICKUP_RADIUS` /
`RACK_RESPAWN` / `DROP_LIFETIME` / `MAX_DROPS` (drops), `DUMMY_DOWN_TIME` / `DUMMY_HEAL_DELAY`, `MIN_DEAD_TIME`.

## Tests

`tests/sim-*.test.ts`. Shared helpers: `tests/sim-fixtures.ts` (a 50 × 9 range with a rack and optional dummies, event
runners) and `tests/sim-yards.ts` (part 2's maps: a physics yard with a crate block, a one-tile tall wall and a covered
strip; a room split by a diagonal of blocks touching at corners; a bot arena round a block of walls; two sealed rooms).

| File | Covers |
| --- | --- |
| `sim-hitscan` | DDA faces and normals, range, outside the map, corners, the diagonal gap at 41 angles, ray–circle, nearest body wins, whizz geometry |
| `sim-weapons` | 600 / 400 / 70 / 40 rpm, semi and bolt presses, tracers, reload times and keyframes, no-reload cases, shell by shell plus interrupt, dry fire, infinite ammo, draw times, wheel and Q impulses, empty slot skipping, grenade cycle, reload cancel, scope |
| `sim-accuracy` | Pattern plus jitter per shot, tail loop, reproducibility across sims and other shooters, burst reset, spread growth, cap and recovery, sidearm spam penalty, moving factor, bullets inside the cone, scoped longshot, pellet fan, a scoped still Longshot perfect on every shot |
| `sim-movement` | Run speeds by weapon, walk, 40 m/s², stop, counter-strafe, turning |
| `sim-damage` | Falloff, armour split, hit fields, god mode, friendly fire, death and score, death drop settling, E pickup and swap, reach, rack refill, G drop, respawn timing and loadout, Space, bot delay, dead soldiers inert, a pickup never through a corner where blocks touch, respawn exactly the delay whichever roster order |
| `sim-combat` | Dummy hits, falls, reset and heal; wall impact and bullet; whizz; knife slash and stab, misses, rates, wall strike |
| `sim-gunplay-determinism` | 30 s of scripted 2 v 2 gunplay (grenades included): identical hashes and event logs every tick, JSON round trip, `reset()` equals a fresh sim, replay reproduces every event |
| `sim-grenade-physics` | Exact parabola; throw speeds, angles, chest-height peak, thrower's velocity; wall reflection (normal × 0.5, sliding × 0.85, angle law at 5–80°, vertical untouched); crate faces and flying over; drop-bounce height = h e², softer impacts, rest; Coulomb floor friction, never reversing; landing and resting on a crate top, rolling off its edge, rolling into its face; covered roof and roof edge; no tunnelling at 60 m/s through a one-tile wall (123 throws) or between corner-touching blocks (270 throws), exact corner hits (tip, inside corner, face beside a corner); 160 random throws in the test yard all rest, never inside a wall, all finite; `predictArc` equals the flight tick for tick |
| `sim-grenades` | Pin and full throw, lob, tap, hold and switch away, infinite redraw, counted grenades running out (next kind, then previous weapon), a thrown grenade flies the predicted arc, dying with the pin out; HE 1.6 s, flash 1.4 s, smoke at rest or 1.5 s; smoke radius, sight blocked at 2.5 s and 14 s, `smokeEnd`; HE falloff curve, damage at 1–5 m, walls, a crate shielding vs a grenade on its top, thrower / teammates / friendly fire / armour, kill credit, dummies; flash by facing, walls and smoke stop it, distance, hold then fade; bounce surfaces and normals, `rest` |
| `sim-los` | Open ground, walls, crates along the floor, corner-touching blocks, grazing a face, symmetry, a point; 3D lines over and under crates, floor blast behind a crate, grenade on a crate top, tall walls, corners, off the map, zero length, symmetry; smoke chord, see-depth, thin young and old clouds, sight needs both |
| `sim-heights` | The heights round ([heights.md](heights.md)): `traceLine` (level over low tops, grazing, a falling line on a top, a climbing one on a face, the corner rule for walls and over low blocks, off the map, the floor line = the 2D rule); bullets over a crate, sandbags and a low wall into a soldier or a dummy, walls and tall blocks with their impacts, pellets, range ends on a crate top, whizz over a low wall, the muzzle; the knife; sight eye to eye, smoke, a bot engaging across a low wall; flashbang and HE over and behind a low wall; determinism; Dust Yard: bullets cross low cover to hit, no face impact below chest height |
| `sim-pathfinding` | Straight and diagonal optimal paths, round a block ending on the goal centre, across the test yard, no path into a sealed room or onto a wall, start = goal, `nearestWalkable` |
| `sim-bots` | Patrol visits several points; reaction 0.25–0.4 s over 8 seeds; turn rate limit; aim error shrinking to its floor; bursts ≤ 6 with pauses ≥ 0.3 s, shooting only below 55 % run speed, strafing; hold fire; AI off; no teammate targets; walls, smoke and flash blindness hide enemies; hears gunfire and running (not walking) through walls, goes to look and engages; a blow from beyond earshot; death, drop, respawn with a fresh brain; puppet commands; determinism and plain-data state; a re-sight is still at least 250 ms |
| `sim-bot-soak` | **Five simulated minutes of 3 v 3 bots on the test yard** (carbine, scattergun and Longshot on each side): state hash equal to a second run every half second, no non-finite number anywhere in the state, no bot alive for 8 s without moving 1 m or firing, more than 10 deaths (about 210 in practice), every bot scores, all three modes used, nobody inside a wall. Runs in under a second. Then **three minutes on a maze** with one-tile doorways and an elbowed one-tile passage: a 4 v 4 fight (same 8 s window) and eight teammates patrolling (12 s window: a crowd queues at the passage; a jam lasts for ever) |
| `sim-bot-nav` | Review. Dummies in the way (planned round, never pushed against for ever); teammates head-on in a one-tile corridor and at its elbow; a crowd in a corridor; a body standing in a doorway |
| `sim-grenade-bodies` | Review. Rolling into a barrel (bounces off its side, metal), flying over it, landing on its top and resting, rolling off the well's rim; a full throw off a palm's trunk; 300 throws at props up to 60 m/s never inside one; `predictArc` exact with props; off a soldier (flesh, not the thrower) and a dummy (cloth); 40 throws past soldiers never inside one |

Coverage of the part 2 modules: 94–100 % of lines (bots 100, blast 100, grenades 100, LOS 100, nav 100, senses 100,
physics 94 — the uncovered lines are the exact-on-a-face fallback).

Shot scenarios (`bun tools/shot.ts <name> <outDir>`; each logs the events and fails the run if a step does not happen):

- `gunplay`: a carbine burst until the test-yard dummy falls; kill the (AI-off) bot and pick up its Longshot; scope,
  fire, reload; the bot respawns.
- `grenades`: an HE banked off the dummy room's west wall (bounces on stone, sand, earth, then the blast); a flashbang
  lobbed ahead while facing it (whiteout ≈ 0.95); a smoke lobbed into the yard that starts, lasts 16.25 s and ends; no
  NaN in the state.
- `skirmish`: three bots a side for 30 s with the camera over the whole yard (the player sits out); logs each bot's mode
  and score every 5 s; fails on fewer than 2 deaths or 20 shots, or any NaN. A typical run: 20 deaths, 138 shots.

Nothing draws grenades, smoke or tracers yet (effects track), so the frames show the soldiers (discs) and the logs tell
the rest.

## Review (adversarial pass after part 2)

Every PLAN §4 number was checked against the code (weapon table, rates, magazines, reloads, draw and run speeds,
spread and recoil, falloff, armour, throw speeds and angles, restitutions, fuses, radii, smoke timings, bot reactions,
respawn). Each defect below was first pinned by a failing test, then fixed:

| Defect | Fix |
| --- | --- |
| A scoped, still Longshot opened to 0.08, 0.16, 0.2 rad at its full rate: only the first shot was perfect | Bolt-actions settle while the bolt is worked (`spread.ts`) |
| A bot's first shot could come a tick before the reaction it drew | The reaction is judged before the tick's share is spent |
| A re-sight within 2 s halved the reaction: 125–200 ms, below the plan's 250 | `BOT.reactAgain` 0.25–0.3 s |
| Bots pushed for ever against training dummies; teammates head-on in a one-tile corridor stalled up to 94 s | Dummies are nav obstacles; right of way by id; a goal given up after 3 stucks |
| Two bots meeting at the elbow of a one-tile corridor both backed off into walls: locked for 30 s and more | `giveWay`: the nearest direction with room, not toward the other |
| Grenades flew through soldiers, dummies and round props | Posts (`grenade-posts.ts`), solved exactly like the tiles |
| A soldier killed by someone earlier in the roster respawned one tick early (191 ticks, not 192) | Its respawn clock starts next tick |
| E reached a weapon through the corner where two blocks touch, into a sealed room | Pickups need a clear line |

The soak now also runs on a tight maze (it catches the elbow jam). Checked without finding defects: the weapon state
machine (switch or pickup during a reload, fire, scope, reload or throw during a draw, death while scoped, reloading or
holding a pinned grenade, respawning with the trigger held, empty-slot fallbacks), hitscan corners and grazing rays,
tunnelling (soldiers through corner gaps, 200 tries; grenades through props and walls), NaN sources (sanitised
commands, all divisions guarded), unbounded arrays (drops capped at 32, smokes at 16, grenades bounded by fuses, the
event log cleared every step), and determinism (no clocks or `Math.random`, arrays only, fixed iteration order; soaks
compare hashes).

## Open issues

Part 2:

- Prop heights for grenades live in the sim (`PROP_TOP` in `grenade-posts.ts`: barrel 1.0, well 0.9, rack 1.6 m);
  world+light may want its prop shaders to match them (or move them into `PROP_INFO` later). A prop kind added without
  an entry is treated as taller than any throw, made of wood.
- Grenades bounce off soldiers but a soldier walking into a rolling grenade does not kick it (it is ignored until it is
  out of the body), and `predictArc` leaves soldiers out (they move).
- A crowd of bots crossing one one-tile passage both ways queues for up to about 9 s before it clears (eight
  teammates in the soak maze). Planned maps have 2–4 tile corridors (PLAN §3); a smarter "pull over into a side tile"
  would make one-tile passages smooth.
- A bot's hearing and sight are generous and its aim settles fast: in the soak a bot lives about 8.5 s. Tune `BOT` and
  `SENSES` once humans play against them.
- Bots do not throw grenades, take cover or work together (PLAN §11 "Better bots").
- No cooking: the fuse starts at the throw. HE has no partial cover (one line to the torso decides).
- `Command.aimDist` does not change the throw's strength.
- The grenade kind cycle and `hasGrenades` treat infinite ammo as "carries every kind".

Part 1:

- Armour halves even the Longshot's 110, so an armoured soldier survives one sniper hit. If that feels wrong, add a
  per-weapon armour penetration.
- There are no headshots (top-down); `headshot` is always false.
- The armour rule applies at spawn. Toggling it does not re-armour living soldiers.
- Determinism holds within one JS engine. `Math.sin`, `Math.cos`, `Math.pow` and `Math.atan2` may differ in the last
  bit between engines, which matters once a server (JSC) and browsers (V8) must agree; snapshots or reconciliation
  will cover it.
- Pellets report one `hit` each (up to 12 per shot); the HUD may merge them per tick.
- Review in part 2 found no defects in part 1. Two cosmetic points were left as they are: a pellet can `whizz` a
  soldier that a later pellet of the same shot hits, and `lastHit` survives a respawn (it carries its tick).
- `BUTTON.Drop` (G) still has no key: the ui track or the lead binds it in `core/input.ts` and `client/controls.ts`.

## Fix round (sim, world and gameplay feel)

After the final review, each confirmed finding was reproduced first, then fixed with a regression test:

| Finding | Fix | Test |
| --- | --- | --- |
| The Scattergun never one-shot past ~1 m | `falloffStart` 4 m (full damage), falloff 0.35, still cone 0.065; bots close in to 4 m | `sim-feel` (kills at 1–4 m, two pumps at 5–6 m, ≤ 12 from 13 m) |
| A semi / bolt click during the cycle was lost | `Soldier.triggerArmed` + `TRIGGER_BUFFER` (0.15 s) | `sim-feel` |
| The Sidearm's recoil looped back to 0 | the tail loop skips the pattern's first entry | `sim-feel` |
| Q did nothing after G | `equip` keeps a carried slot for Q | `sim-feel` |
| More than 5 a side spawned stacked | `spawnSpot` (free points, then rings round them); coincident circles pushed apart | `sim-spawns` |
| (found by the soak) squeezed into the well | circles resolved in passes, bodies before props | `sim-spawns` |
| Range dummies shielded each other, 20 / 35 m off screen | a lane per dummy, the plank platform (wood footsteps), a lookout camera | `world-range`, `world-map` |
| Palm trunks / the floodlight pole let bullets and sight through | `GameMap.stems` in `traceLine`, mirrored in the eye row | `sim-stems`, the world `occlusion` scenario |
| Smoke never drifted | `SMOKE_DRIFT` in `stepSmokes`, carves with it, the canister stays (`originX / Y`) | `smoke-drift` |
| Top-of-block impacts sprayed from the floor | `floorImpact` spawns at the impact's z | `effects-block-top` |

## Team sight and explosion deafness (the user's asks after P2)

**Team sight** (`sim/team-sight.ts`, the radar's spotting: "only show enemies when you see them or your teammates see
them"). Once a tick, after the world's phases (`Sim.step`, last), each team learns which enemies it sees: any living
member with the enemy on its screen — `inBotView`, the rules' view round it leaned along its aim (what a player
standing there has in view; a whiteout shrinks it by `sightScale`, to nothing at the blind limit) — within the
weather's visibility (`withinVisibility`) and eye to eye (`soldiersSee`, stance eye heights: walls, tall blocks and
dense smoke hide it, low cover does not); or an enemy wearing a `spotted` status a member dosed (drones, flares:
later). No field of view: a top-down screen shows all round.

- `SimState.sightings` (appended): one `Sighting` per (team, enemy) in the enemy's present life, sorted by team then
  id — `seen` this tick, `x, y, at` where and when last seen, `by` who saw it (the first in roster order), `life` its
  `deaths` then. Dying ends a sighting (kept, unseen); a respawn drops it (a new body); a soldier who leaves is
  forgotten; a reset clears them. `sightingOf(state, team, id)`, `teamSees(state, team, id)`, `inView`.
- The `sighting` event (appended) announces each change: seen (by, where) or lost (where last seen).
- Cost: one line of sight per enemy pair at most, only when one has the other on screen and its team does not see it
  yet this tick: ~0.1 ms a tick for 32 v 32 bots on Dust Valley, ~0.2 ms for 64 packed in view of each other.
- It draws no randomness and writes nothing else: the golden master is unchanged. Bots do not read it yet (callouts,
  a server's "what to send whom" can).

**Explosion deafness** (`sim/bang.ts`: "when an explosion happens near the character, the sound becomes numb for a
short duration"). How a bang deafens is shared now: `BangDef` (near, far, through a wall, the least, the wall test's
height), `bangAt`, `deafen` (one soldier: `deafened` by distance, whichever way it faces, `throughWall` with a wall of
the tile height field between the bang and its ears) and `deafenAround` (every living soldier). The flashbang's bang
goes through it unchanged (`BANG`, to the bit); an HE blast now deafens too (`HE.bang`: whole within 3 m, about half
at 8.5 m, nothing from 14 m, half through a wall), the thrower, teammates and bots alike, before its blow lands (one it
kills goes down deafened), from where it went off. Numb ~4 s at arm's length (the status's 1.5 s hold, then 0.4/s).
A deafened bot hears less far meanwhile (its hearing mod): a shot 13 m off goes unheard until its ears come back. P4's
explosive payloads take a `BangDef` of their own. No golden log changed: the scripts with an HE have only scripted
soldiers, and the bot scripts throw none.

Tests: `sim-team-sight` (a teammate's eyes, walls, smoke, low cover, each side's own screen, visibility and a
whiteout, the dead, the `spotted` status, last seen and the time since, death and respawn, leave and reset, sorted
records, determinism, nothing else written), `sim-he-deafen` (the curve, the doses by distance and through a wall,
hold and fade, a kill deafened, a bot's hearing, determinism).
