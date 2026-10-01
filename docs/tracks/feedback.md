# Feedback round (lead)

The user played main and asked for five changes. Part 1 did the sim side of all five, test-first, plus the plan and
architecture updates (sections 1–5 below); part 2 the client side — what the player sees (effects, soldier,
render/world, ui) on the sim's APIs; the user tested both on main: "works great". Part 3 is polish (the arc's
shadows, a grenade aimed at the floor under the cursor) and a live check of all five together.

1. "Bots can see me when I can't" → **fair bot vision**.
2. "Explosions should have effect on weapons on the ground or bodies" → **blasts shove loose things**.
3. "Throwing should have only one mode, and throw where my mouse is" → **one throw, aimed at the cursor**.
4. "Bullets that go through smoke destroy that line for a short duration (CS2)" → **smoke carving**.
5. "Flash bangs do not have any effect on bots" → **flashbangs really blind bots**.

## 1. Fair bot vision (`sim/bot-senses.ts`)

Diagnosis: bots saw 40 m in a ±1.9 rad cone, while a player's screen shows about ±13.3 × ±7.5 m. Now a bot sees only
what a player standing where it stands would have on screen: `botView(s, rules)` is the rules' view rectangle
(`SimRules.botViewHalfWidth` × `botViewHalfHeight`, 13.3 × 7.5 m by default, from the view height setting at 16:9 in
`client/game.ts rulesFrom`) round the bot, leaned along its aim by `SENSES.lookAhead` (0.3) × its aim distance, capped
at `SENSES.lookAheadMax` (5 m) — the camera's `LOOK_AHEAD` / `LOOK_AHEAD_MAX` (a test holds them equal). It still
needs line of sight, its field of view (or 3 m, or its current target). Hearing sends a bot to look, never to fire.
Symmetric in spirit: a bot fighting you is on your screen when you look at it (tested over 400 placements). On Dust
Yard the mean hit distance fell from about 20 m to about 10 m with as many deaths; the soak tests are unchanged.

## 2. Blasts shove loose things (`sim/blast-push.ts`)

`explodeHe` calls `pushLoose`: every loose weapon (`drops`, not `fromRack`) and every grenade (resting, rolling or
flying) within `PUSH.radius` (6 m) gets a shove straight away from the blast — strength `1 − d / 6` along the floor
direction, × `PUSH.drop` (6.5 m/s) or `PUSH.grenade` (8 m/s), plus `PUSH.lift` (0.45) of it upward — if the blast
reaches it through the height field (`clearLine` from 0.2 m above the blast to 0.15 m above the thing: walls stop it,
a crate shields a floor blast). A weapon gets spin; a grenade stops resting and tumbles. They fly, bounce and settle
with their own physics (a weapon a metre off skitters about 4 m and settles in about a second; a grenade about 6 m). Each shove
emits `push` `{ grenadeId, targetKind: "drop" | "grenade", targetId, x, y, z, vx, vy, vz }`. Living soldiers get no
knockback.

**For the client** (corpses, casings, magazines, chips, debris): on `explode` call
`blastPush(sim.map, e.x, e.y, e.z, x, y, z, seed)` → `{ strength, dx, dy }` or null (out of reach or behind a wall),
then `pushVelocity(push, PUSH.corpse /* 3.5 */ or PUSH.particle /* 12 */)` → `{ vx, vy, vz }`.

## 3. One throw, aimed at the cursor (`sim/grenade-throw.ts`, `sim/grenades.ts`)

- Fire pulls the pin (`pin`), hold to aim, release to throw (`throw`, `lob` always false). **Alt does nothing** with
  a grenade in hand. `grenadeHold` is 0 or 1 (2 is no longer used).
- Every throw leaves the soldier's centre at `THROW.height` (1.2 m), pitch `THROW.pitch` (18°), along the aim; only
  the speed changes (≤ `THROW.maxSpeed` 14 m/s, the old full throw: peaks at 2.16 m, never over a 2.2 m wall).
- The speed is solved (`throwSpeed`, 14 bisection steps, ~0.6 ms) with the sim's own `stepGrenadeBody` over the map's
  **floor materials without its walls, roofs or props**, so that the grenade **ends** `min(aimDist, THROW.maxRange)`
  (16 m) along the aim: it comes to rest there, or — thrown far and still rolling when its fuse runs out — goes off
  there. (Solving for "comes to rest" alone would make a far HE go off short of the cursor, since a long throw rolls
  for 2.5 s against a 1.6 s fuse; ending at the cursor is what the user asked for, and it is the rest point for every
  throw that stops before its fuse — HE up to about 8 m.) On open ground the end is within millimetres of the cursor
  (tested within 0.5 m for every kind, 2–16 m, any direction, over sand, stone, earth and planks); walls and props then
  deflect the real throw.
- The thrower's own velocity is no longer added (the aim point is the aim point, running or not).
- **For the client**: `throwArc(sim.map, { x, y, aim, aimDist }, kind)` (grenades.ts) is exactly the throw: `points`
  (launch, then one per tick), `bounces`, `end` (where it rests or goes off — the cursor on open ground), `rested`.
  Effects already calls it with the cursor distance (`frame.aim`). `fuseTicks(FUSE[kind])` is the tick it goes off.

## 4. Smoke carving (`sim/smoke-carve.ts`, `sim/los.ts`)

- Every bullet whose ray crosses a cloud (`firing.ts`, per pellet) carves a tunnel: a capsule of
  `CARVE.bullet.radius` (0.45 m) round the part of the ray inside the cloud's full disc, refilling over 1.75 s. An HE
  carves a disc of its radius (4.5 m) round the blast, refilling over 3 s. A hole's open radius is
  `carveRadius(cloud, carve)` = radius × (1 − (age / refill)²): wide open at first, swirling shut toward the end.
- State: `SmokeCloud.carves: SmokeCarve[]` (`ax, ay, bx, by` the axis — a blast's ends are both its centre —
  `radius`, `at` the cloud's age when carved, `refill`); at most `CARVE.max` (16) per cloud, the most filled-in one
  giving way; pruned once filled (`stepSmokes`). Hashed like the rest of the state.
- Event `smokeCarve` `{ smokeId, source: "bullet" | "blast", ax, ay, bx, by, radius, refill }`.
- Sight: only the **dense** stretches of a line count toward `SMOKE_SEE_DEPTH` (`denseSpans`: the cloud's current disc
  less its open carves, binary at the open radius), so `lineOfSight` — bots, flashbangs, `Visibility.canSee` — sees
  down a fresh tunnel but not across or beside it. Hitscan damage ignores smoke, as before.
- **For the client**:
  - `smokeSeeReach(cloud, ox, oy, dx, dy, max)` (los.ts): how far the eye sees the floor along a ray through one cloud
    (Infinity: it hides nothing) — the per-cloud cut of the eye row (`client/sight.ts smokeCut` and the GPU pass must
    match it; tested equal to `smokeClear` over 4000 random segments with and without carves). Append the carves to
    the uniform layout (nearest / newest N) and walk the same intervals in GLSL.
  - `smokeDensityAt(cloud, x, y)` and `carveOpenAt(cloud, x, y)`: density / openness at a point with a soft edge
    `CARVE.edge` (0.2 m) wide, half open at the open radius — for pushing smoke particles out of a tunnel.

## 5. Flashbangs really blind bots (`sim/bot-blind.ts`)

Diagnosis: `popFlash` already blinded everyone by facing and distance, but bots only reacted at `flashBlind` ≥ 0.5 —
a side-on or distant flash did nothing — and a blinded bot just lost its target silently. Now:

- **Partly blinded** (below `BLIND.limit` 0.5): its screen shrinks (`sightScale(amount)` = 1 − (amount / 0.5)²), its
  aim error grows by `BLIND.aimError` (0.8 rad) × amount (and its fire tolerance with it), it turns slower
  (`turnScale`: down to 30 % at the limit). A side-on flash at 5 m (about 0.24) makes it miss most shots: measured,
  a mean aim error over 3 × the unflashed one and under 60 % of the hits.
- **Blinded** (0.5 or more): mode `"blind"` — it drops the fight (target forgotten), and panics: a bot flashed
  mid-fight sprays wildly for 0.3–0.7 s at where it last saw the enemy half the time (`BLIND.sprayChance`,
  ±0.35 rad swings); then it turns its face away from the flash (`BotBrain.flashX/Y`, heard from the `blind` event) and
  staggers back from it at a walk, weaving, while `flashHold` lasts; as the whiteout fades it stands turned away.
  Hearing meanwhile only updates where it will look.
- **Recovery** (below the limit again): it searches where it last saw or heard the enemy (or where the flash came
  from, if it was not fighting); the next enemy it sees takes a fresh reaction (0.25–0.4 s, first-sight aim error)
  plus `BLIND.daze` (0.3–0.6 s, once), and what is left of the whiteout still shrinks its view and spoils its aim.
- A bot facing a flash at 5 m (about 0.96) is blind for about 2.75 s: no aimed fire for the whole hold, tested.
  Teammates' flashes blind bots the same way; a flash behind a wall or in smoke does nothing (tested identical to no
  flash at all).
- **For the client**: `s.flashBlind` (0..1) on any soldier drives the blinded pose (forearm over the eyes, head turned
  away, stagger — scaled by it); `s.bot.mode === "blind"` is the panic; `blind` events carry the amount and where the
  flash was. The local player's whiteout and afterimage are unchanged (they read the same fields).

## The client side (part 2)

**Carving, seen** (`client/sight-carve.ts`, `render/glsl/smoke-carve.ts`, `systems/effects-carve.ts`). The frame
carries up to `MAX_CARVES` (32) holes (`uCarve`, `uCarveA`, `uCarveB` appended to the frame block; the least filled
in are kept, `limitCarves`). The GPU eye row walks each cloud's disc less its holes by the sim's rule (`carvedReach`
= `smokeSeeReach`); `sight-carve.ts` is its CPU reference, tested equal to the sim on 4000 random rays, so the fog of
war, `Visibility.canSee` and the bots agree on what a tunnel shows. A cloud's puffs are the lit kind `CarvedSmoke`:
the particle shader cuts them where the holes are (a ragged rim swirling shut as it refills), `carveAside` shoulders
them out of the holes, a bullet's tunnel throws wisps off its walls and a blast's hole a ring of smoke. The radar and
the debug views use the same discs (`smokeDisc`). The smoke track later reworked the cloud's look and the tunnel's
roots (`docs/tracks/smoke.md`) on these hooks.

**Pushes** (`client/rig/corpse-push.ts`, `systems/effects-push.ts`). On `explode` the soldier system shoves every
fallen body by `blastPush` × `PUSH.corpse`: it slides, lifts a little, spins and rocks, bounces and settles, stopped by
solid tiles and props; the blood pool stays where it bled; kept corpses keep their motion. `Particles.push` shoves the
lit particles round a blast (brass, magazines, chips, debris, dust and smoke; never bullet holes or tracers). The sim
moves the weapons and grenades on the floor.

**Flashed** (`client/rig/blind.ts`, `systems/effects-flashed.ts`). Scaled by the rig's eased `flashBlind` (up in a
flinch, down with the whiteout), the off-hand forearm goes over the eyes, the head turns away from the flash, the
upper body leans back and sways, the gun sags; both arms are solved again (legs untouched: the sim walks a panicking
bot backwards). The soldier system feeds it the flash's direction from `blind` events. A flashed soldier other than
the player gets a white glint at its eyes and a white star on its name tag (`ui/floaters.ts`, `ui/css/marks.css`).

## Polish and the live check (part 3)

**The arc's shadows** (`systems/effects-arc-shadow.ts`, `effects-grenades.ts drawArc`). Each dot of the held
grenade's arc casts a soft footprint (the grenade entity's shadow mode) where the sun puts it: `sunShadowAt` walks the
tile height field toward the sun (a solid or a roof in the way: no shadow) and away from it down the ray, onto the
floor or a solid's top; none on a wall's face, under a roof, or with the sun below `MIN_SUN` (sin 0.2). Darkness ×
the dot's alpha × (1 − darkness of the hour): none at night (the moon casts none worth seeing). Softer and fainter with
height, a little long along the sun. A shadow falling more than `ARC_SHADOW.reach` (1.5 m) from its dot fades out over
`reachFade` (1.5 m): at golden hour (sun 22° up, 2.5 m of floor per metre of height) a high arc's shadows would land
metres away as a stray dotted line, so only the low end of the throw keeps them, meeting the arc where it lands; at
noon (72°) every dot's shadow runs close under it — the gap between dot and shadow reads the height, over a low wall's
top too. Checked on the GPU (`fb-arc`, golden hour, noon and night): a height cue, not clutter; about 20 extra entity
draws while a grenade is held.

**Aimed at the floor** (`client/aim.ts`, `client/game.ts updateAim`, `ui/game-ui.ts`). Found while building the live check
(and visible in the first `fb-arc` stills: the crosshair ~17 px beyond the ring's centre): the throw landed short of
the crosshair. The cursor aims at chest height (`AIM_HEIGHT`, so shots land where the crosshair is
drawn), and the perspective camera puts the floor point under a chest-height point about 6 % of its distance from the
view's centre closer to it (half a metre near the screen's edge; the HE ring's radius is 0.45 m). With a grenade in hand
the cursor now aims at the floor under it (`cursorAimHeight(slot)`: 0 for the grenade slot); the stick's crosshair is
drawn at the same height. `frame.aim` is that point, so the arc, the ring and the throw all end on the crosshair.
Tested with the real camera settling on the cursor (`feedback-throw-aim`: within 2 px at 1280 × 720, anywhere on
screen; at chest height it was 10+ px short at the edge). Scenario throws with `__scrim.setAim` are unchanged (the aim
point is the target).

**Scenarios** (`tools/scenarios/feedback.ts`, `feedback-live.ts`; all run clean on the GPU):

| Scenario | Shows and checks |
| --- | --- |
| `fb-carve` | A tunnel down a bullet's line, a burst, refilling, closed; Viper shows down the tunnel; the GPU eye row vs the sim's line of sight: 0 of ~5200 points differ at every step |
| `fb-he-smoke` | An HE in a cloud blows a 4.5 m hole (the fog opens: 0 of 5336 differ), refilling over 3 s, closed |
| `fb-push` | Viper's body shoved 0.9 m and his carbine 1.3 m; the brass flies; the blood pool stays |
| `fb-throw` | HE at 4, 9 and 15 m: 0.00, 0.02 and 0.25 m from the aim point (the 15 m one still rolling when its fuse ran out), each where the arc said; one banked off a wall ends as drawn |
| `fb-flash` | A facing bot: blind 1.0, backs off 4 m, searching by 3.3 s, fighting by 4.8 s; a side-on one: 0.25, keeps fighting; the player (back turned): 0.08 |
| `fb-vision` | The bot 11 m off (on the player's screen) fires 6 times in 1.4 s; the one 21 m off never |
| `fb-arc` | The arc's shadows at golden hour, noon and night: near, far, over a low wall, pin out and in |
| `fb-live` | All five together in the live loop (below) |

**The live check**: `SHOT_LIVE=1 SHOT_QUERY="ai=1&bots=3v3" bun tools/shot.ts fb-live <outDir>` — real mouse and keys,
three bot teammates against three enemies, AI on, the player in god mode, about 100 s. Enemies are staged (teleported,
held as puppets until the moment) only where a check needs one in place. Measured:

- Fair vision: of 24 enemy shots at the player, none came from off the screen the player has looking its way; 4 came
  from off the screen as it was — three with the player looking 125–155° away (the camera leaned away), one while the
  camera was still swinging round (29°). Symmetric by design: a bot sees what a player standing there would.
- Throws: every HE, flash and smoke thrown with the mouse on open sand (9 and 15 m, the flash, the push, the smoke and
  the HE into it) ended 0.00 m from the floor point under the cursor, the drawn ring 0 px from the crosshair.
- A flash 4 m in front of an enemy facing the player: blind 0.99, mode `"blind"` at once (the star on its tag, the
  forearm up), out of its panic (searching) within 6 s; the player, looking away, 0.09.
- An enemy shot dead, an HE at its feet: the body shoved 1.49 m and its gun 2.67 m (3 `push` events).
- A smoke thrown 9 m off hides the enemy behind it; a short burst carves tunnels (4 carve events), the enemy shows down them
  (`canSeeSoldier`), the GPU eye row agrees with the sim (0 of 5189 points differ); an HE into the cloud blows a hole
  (0 of 5281 differ).

## Contract changes (all appends)

- `state.ts`: `SimRules.botViewHalfWidth`, `botViewHalfHeight`; `BotMode` `"blind"`; `BotBrain.flashX`, `flashY`,
  `sprayTimer`, `dazeTimer`; `SmokeCloud.carves` and `SmokeCarve`. `grenadeHold` 2 unused.
- `events.ts`: `smokeCarve`, `push`. Audio maps both to silence (`audio/cues.ts`).
- New modules: `bot-blind.ts`, `blast-push.ts`, `smoke-carve.ts`, `grenade-throw.ts`. `THROW` and `throwLaunch` moved
  from `grenade-physics.ts` to `grenade-throw.ts` with a new shape (`throwLaunch(map, thrower, fuse)`); `grenades.ts`
  re-exports `throwLaunch`, `fuseTicks` and adds `throwArc`; `throwGrenade(ctx, s)` lost its `lob` argument.
- `los.ts`: `smokeClear` honours carves; new `denseLength`, `smokeSeeReach`. `bot-senses.ts`: `inBotView(..., scale)`,
  `SENSES.blindLimit` = `BLIND.limit`; `investigate` leaves a blinded bot's mode alone.
- Client (parts 2–3): the frame block's `uCarve`, `uCarveA`, `uCarveB` (`MAX_CARVES` 32); lit kind `CarvedSmoke`
  (12); `Particles.push`; `FrameInfo.aim` is on the floor while the local player holds a grenade (`client/aim.ts`);
  `drawArc(fx, frame, out)` takes the draw lists (for the shadows' entities).

### Files of other tracks edited (surgically)

- `src/audio/cues.ts`, `tests/audio-cues.test.ts`: the two new events are silent.
- `src/client/systems/effects-grenades.ts`, `effects.ts`: the arc is `throwArc` at the cursor distance (the lob flag
  and the thrower's velocity left the cache key); the debug `arc(x, y)` lost its lob argument.
- `src/ui/format.ts` (the grenade hint), `src/ui/menus.ts` (the controls line): no more lob / right-click throw.
- `tools/scenarios/sim.ts`, `core.ts`, `audio.ts`, `effects.ts`, `effects-kit.ts`, `perf-kit.ts`: throws that used
  Alt (the lob) now use Fire at their aim point.
- Tests of other tracks whose smoke literals needed `carves: []`: `smoke`, `world-sight`, `integration-dust-yard`,
  `effects-budget`, `frame-builder`, `effects-events`; `integration-controls` (alt does nothing with a grenade),
  `integration-dust-yard` (random throws are real aimed throws).
- Part 2: `client/frame-builder.ts`, `particles.ts`, `sight.ts`, `visibility.ts`, `systems/effects.ts`,
  `effects-blasts.ts`, `soldiers.ts`, `rig/rig.ts`; `render/frame.ts`, `frame-uniforms.ts`, `occlusion-layout.ts`,
  `glsl/occlusion.ts`, `glsl/particles.ts`; `ui/game-ui.ts`, `radar.ts`, `floaters.ts`, `css/marks.css`;
  `tests/frame-builder.test.ts`.
- Part 3: `client/game.ts` (`updateAim`), `client/system.ts` (the `FrameInfo.aim` doc), `ui/game-ui.ts` (the stick's
  crosshair height), `systems/effects-grenades.ts`, `effects.ts`.

## Tests

| File | Covers |
| --- | --- |
| `sim-bot-vision` | The screen equals a player's (size, look-ahead, view height setting); 10 m east seen and shot, 20 m never; 9 m north off screen; aim leans it; lost on leaving the screen; symmetric; heard shots never make it fire off screen |
| `sim-bot-flash` | `sightScale` / `blindAimError` / `turnScale`; a smaller screen when partly blind; a facing flash at 5 m: blind for over 2 s, only a brief wild spray, turned away and backed off, then fighting and hitting again; fresh reaction plus daze; teammates too; determinism; side-on: still fighting, aim 3× worse, under 60 % of the hits; behind a wall or in smoke: exactly as with no flash |
| `sim-smoke-carve` | A tunnel down the bullet's line (clear along it, blocked across and beside it), ends on the rim, `smokeCarve`; refills and is pruned; misses and unborn clouds; damage ignores smoke; a bot sees down the tunnel and loses it; HE disc clears then refills; out of reach; bounded (the most filled gives way; a blast outlives bullets); hashed and deterministic; density / openness queries; `denseLength` and `smokeSeeReach` agree with `smokeClear` (4000 segments) |
| `sim-blast-push` | Direction, falloff, lift, reach; walls and crates block; on top of it; weapons shoved, spun, `push`, settled; wall and rack; never through a wall (40); no knockback on soldiers; grenades shoved, bounce, rest again; an HE blown by another goes off where it was blown; never through a wall (60); determinism |
| `sim-grenade-throw` | The launch (pitch, height, peak under 2.2 m); speed monotonic in distance, ≤ max, every kind reaches 16 m; a running thrower still hits the aim point; every kind within 0.5 m of the cursor, 2–16 m, any direction, on sand and on mixed floors; a near throw rests at the cursor; clamped at 16 m; banks off a wall; one pin, one throw, `lob` false; Alt does nothing; `throwArc` is the throw tick for tick, ending where it goes off |
| `feedback-sight` | The eye row's smoke cut (CPU reference) equals `smokeSeeReach` on 4000 rays; down a fresh tunnel, beside it, refilling, filled; the CPU row vs `lineOfSight` round an eye in carved smoke; the frame carries the holes (`smokeDisc`, packing, `MAX_CARVES`, the shaders declare and walk them) |
| `feedback-effects` | Puffs shouldered out of a tunnel and a blast's hole; wisps and a ring thrown out; the cloud drawn as carved smoke; `Particles.push`; brass skitters, bullet holes and brass behind a wall stay; a flashed enemy's glint |
| `feedback-soldier` | A body shoved: slides, lifts, spins, rocks, settles; walls stop it; the pose goes with it; the soldier system shoves the fallen, not the living; the flashed pose (forearm, head away from the flash, scaled by blindness) |
| `feedback-arc-shadow` | `sunShadowAt`: on the floor, straight under at noon, on a low wall's top, beyond it, none on a wall's face, where a solid keeps the sun off, under a roof, with a low sun, on the ground; the arc's shadows close under it at noon (fainter with the pin in), only near the landing at golden hour, none at night |
| `feedback-throw-aim` | A grenade aims at the floor, a gun at chest height; thrown with the mouse it lands within 2 px of the cursor anywhere on screen; at chest height it would land 10+ px short at the edge |

## Tuning knobs

`SENSES.lookAhead` / `lookAheadMax` (keep equal to the camera's), `SimRules.botViewHalfWidth/Height`; `BLIND` (limit,
aimError, turnLoss, sprayChance, spray, sprayError, spraySway, stagger, staggerRate, daze, fightMemory); `PUSH` (radius,
drop, grenade, corpse, particle, lift, spin, tumble); `CARVE` (bullet and blast radius / refill, max, edge); `THROW`
(pitch, height, maxSpeed, maxRange, solveSteps). Client: `ARC_SHADOW` (radius, spread, dark, fade, reach, reachFade)
and `MIN_SUN` (effects-arc-shadow.ts); `MAX_CARVES`.

## Open issues

- `SENSES.sightRange` (40 m) is no longer reached (the screen is smaller); kept as a safety cap.
- A flashed bot's partial blindness uses the whiteout amount directly; bots do not yet "hear" the flash pop to turn
  away before it goes off, nor avoid looking at a grenade in flight (CS players do).
- Carves are 2D (a blast's disc ignores walls between it and a cloud on the other side of a wall).
- An enemy can shoot the player from off the screen as it is when the player looks away (the camera leans up to 5 m
  toward the cursor, so the far side shows less): 4 of 24 shots in the live check. By design (a bot sees what a player
  standing there would, and a player looking its way sees it), but the first thing to check if the user reports being
  shot from off screen again.
- A throw past `THROW.maxRange` (16 m) stops short of the cursor (the ring shows where); near the screen's edge with the
  camera leaned, the cursor can be 18 m off.
- The arc's shadows fall on the tile height field only: not on props, bodies or wall faces; at golden hour a high throw
  shows its shadows only near the landing (by design, above).
