# Feedback round — the sim side (lead, part 1 of 3)

The user played main and asked for five changes. This part does the sim side of all five, test-first, plus the plan
and architecture updates; the client side (effects, soldier, render/world, ui) builds on the APIs below.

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

## Contract changes (all appends)

- `state.ts`: `SimRules.botViewHalfWidth`, `botViewHalfHeight`; `BotMode` `"blind"`; `BotBrain.flashX`, `flashY`,
  `sprayTimer`, `dazeTimer`; `SmokeCloud.carves` and `SmokeCarve`. `grenadeHold` 2 unused.
- `events.ts`: `smokeCarve`, `push`. Audio maps both to silence (`audio/cues.ts`).
- New modules: `bot-blind.ts`, `blast-push.ts`, `smoke-carve.ts`, `grenade-throw.ts`. `THROW` and `throwLaunch` moved
  from `grenade-physics.ts` to `grenade-throw.ts` with a new shape (`throwLaunch(map, thrower, fuse)`); `grenades.ts`
  re-exports `throwLaunch`, `fuseTicks` and adds `throwArc`; `throwGrenade(ctx, s)` lost its `lob` argument.
- `los.ts`: `smokeClear` honours carves; new `denseLength`, `smokeSeeReach`. `bot-senses.ts`: `inBotView(..., scale)`,
  `SENSES.blindLimit` = `BLIND.limit`; `investigate` leaves a blinded bot's mode alone.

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

## Tests

| File | Covers |
| --- | --- |
| `sim-bot-vision` | The screen equals a player's (size, look-ahead, view height setting); 10 m east seen and shot, 20 m never; 9 m north off screen; aim leans it; lost on leaving the screen; symmetric; heard shots never make it fire off screen |
| `sim-bot-flash` | `sightScale` / `blindAimError` / `turnScale`; a smaller screen when partly blind; a facing flash at 5 m: blind for over 2 s, only a brief wild spray, turned away and backed off, then fighting and hitting again; fresh reaction plus daze; teammates too; determinism; side-on: still fighting, aim 3× worse, under 60 % of the hits; behind a wall or in smoke: exactly as with no flash |
| `sim-smoke-carve` | A tunnel down the bullet's line (clear along it, blocked across and beside it), ends on the rim, `smokeCarve`; refills and is pruned; misses and unborn clouds; damage ignores smoke; a bot sees down the tunnel and loses it; HE disc clears then refills; out of reach; bounded (the most filled gives way; a blast outlives bullets); hashed and deterministic; density / openness queries; `denseLength` and `smokeSeeReach` agree with `smokeClear` (4000 segments) |
| `sim-blast-push` | Direction, falloff, lift, reach; walls and crates block; on top of it; weapons shoved, spun, `push`, settled; wall and rack; never through a wall (40); no knockback on soldiers; grenades shoved, bounce, rest again; an HE blown by another goes off where it was blown; never through a wall (60); determinism |
| `sim-grenade-throw` | The launch (pitch, height, peak under 2.2 m); speed monotonic in distance, ≤ max, every kind reaches 16 m; a running thrower still hits the aim point; every kind within 0.5 m of the cursor, 2–16 m, any direction, on sand and on mixed floors; a near throw rests at the cursor; clamped at 16 m; banks off a wall; one pin, one throw, `lob` false; Alt does nothing; `throwArc` is the throw tick for tick, ending where it goes off |

## Tuning knobs

`SENSES.lookAhead` / `lookAheadMax` (keep equal to the camera's), `SimRules.botViewHalfWidth/Height`; `BLIND` (limit,
aimError, turnLoss, sprayChance, spray, sprayError, spraySway, stagger, staggerRate, daze, fightMemory); `PUSH` (radius,
drop, grenade, corpse, particle, lift, spin, tumble); `CARVE` (bullet and blast radius / refill, max, edge); `THROW`
(pitch, height, maxSpeed, maxRange, solveSteps).

## Open issues

- The GPU eye row and `client/sight.ts` do not yet honour carves (client part): until they do, the fog of war draws
  smoke-hidden ground dark while `Visibility.canSee` (the sim's rule) already shows enemies down a tunnel.
- `SENSES.sightRange` (40 m) is no longer reached (the screen is smaller); kept as a safety cap.
- A flashed bot's partial blindness uses the whiteout amount directly; bots do not yet "hear" the flash pop to turn
  away before it goes off, nor avoid looking at a grenade in flight (CS players do).
- Carves are 2D (a blast's disc ignores walls between it and a cloud on the other side of a wall).
