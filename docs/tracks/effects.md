# Effects track — every visual effect, decals and the post layers (M3/M4)

PLAN §3 "Effects catalogue" (the "What you see" column), the decal map, the new post layers (§3 Post-processing, §7
M3/M4), driven by `ctx.sim.events` the way Sonic Sense's `game/effects.ts` is. What the track built, the hooks it
filled, the contract changes the lead should fold into [ARCHITECTURE.md](../ARCHITECTURE.md), the tuning knobs, and
what is left.

## What you see

| Event | Effect |
| --- | --- |
| `shot` | A muzzle flash: an emissive star of flame tongues fanning out of the muzzle, the long one forward (lit kind `Flare`, so it keeps its colour on sunlit sand), a fainter additive star over it for the bloom, a few sparks; a warm **shadow-casting flash light** for 60 ms (priority over lamps; a fifth of its power by day, all of it at night, so one shot lights a dark room); a smoke wisp off the muzzle; the local player's **camera kick** back along the shot and a little shake, per weapon; **brass** thrown to the right (a shotgun hull 0.32 s later on the pump, the Longshot's case 0.5 s later on the bolt) |
| `bullet` | A **tracer on every bullet**: a streak whose head flies at 80 m/s from the muzzle, stops at the impact and lets its tail catch up. The sim's tracer round (every 3rd for the carbine and sidearm) is brighter, thicker and longer; pellets are short and dim |
| `whizz` (local) | A flinch (a small kick away from where the round passed, a touch of shake) and that round's tracer is drawn bright as it streaks past |
| casings | Lit, oriented brass cylinders that tumble, bounce on the floor (bouncy on stone, dead on sand) and off wall faces, land on crate tops, slide and rest, glint in the sun and in lamps (cylinder normal, specular), and stay 14–20 s |
| `reload` `magOut` | The magazine falls from the gun (lit `Brick`), bounces once or twice and lies ~28 s |
| `impact` wall | Sparks off stone and metal (a streak off glancing hits), a dust puff in the wall's colour, chips that fall and bounce (splinters off crates, sand out of sandbags), and a **bullet hole** standing on the face (lit `WallMark`: an upright quad on the face, dark pit, pale chipped ring, cracks; 160 at most, 45 s each) |
| `impact` floor | A spray of sand or earth thrown forward, or stone dust and a few sparks and chips; a small mark in the decal map |
| `hit` body | Blood mist out of the far side and droplets flung along the blow that **land as blood decals** where they fall (particles report their landing); the local player gets a **damage arc** toward the source |
| `hit` / `death` dummy | Straw and a puff of hay dust |
| `death` soldier | A **blood pool** that spreads under the body (where it falls, along the killing blow) over ~4.6 s |
| `step` | A **footprint** that fades (sand, earth; faint on stone; left and right feet), and a dust puff when running on sand or earth |
| grenades | **SDF grenades** (`grenade` entity): the HE an olive egg in a frag grid with the spoon and ring, the flashbang a pale steel tube with a black band and vents, the smoke a green-grey canister with a cream band; tumbling end over end in flight, rolling across their axis on the ground, a soft **shadow** thrown along the sun (longer and fainter the higher it flies), a faint trail in flight |
| holding a grenade | The **predicted arc** (`predictArc` from the sim) as dots, faint before the pin is out and bright once it is; rings at the bounces and at the landing, in the grenade's colour |
| `bounce` | Sparks off stone and metal, dust off sand and earth, by impact speed |
| `explode` | A white-hot core and licks of flame, **lit smoke** boiling up (lit by the fire, then the sun), a **shockwave ring warping the screen** (shock pass), a **ground dust ring** racing out, bouncing **debris**, embers, a **scorch** decal, a **big shadowed light** flash plus a lingering fire glow, **heat haze** for 3.4 s, a **heavy shake** and kick by distance, a short warm screen flash when close |
| `flash` | A white shadowed light, a pop of sparks and white smoke, a shake; a short white screen flash nearby |
| `blind` (local) | The **whiteout** follows the sim's `flashBlind` every frame; the frame of the bang is frozen as the **afterimage**, which shows through as the white fades |
| `smoke` | A **thick lit cloud** recomputed every frame from `smokeExtent()` (28 seeded puffs turning slowly, spread and sized by the current radius, opacity by density), so it swells for 2 s, holds and thins exactly as the sim's line of sight and the fog of war do; wisps curl off its edge downwind; the canister lies at its heart hissing out its first seconds |

Post layers from the local soldier (`effects-post.ts`): **damage arcs** (one per recent blow from a different
direction, up to 4, fading over 0.9 s; the strongest also drives `damage` / `damageDir`), **low-HP** desaturation
below 45 HP with a heartbeat that quickens as it falls (and full drain while dead), the **sniper scope** mask round the
aim point (a lens rim, a fine cross with a gap and stadia ticks) with the camera pushed along the aim (3.5 / 6 tiles
per level), the **flashbang whiteout and afterimage**, and short **screen flashes** from blasts close by. The
composite (`glsl/post.ts`) gained the arcs loop, the low-HP edge, the new scope; the shock's chromatic fringe was
toned down (it outlined walls in rainbow).

**Fog of war.** An enemy's effect at a point the local eye cannot see (`ctx.visibility`) is not drawn: muzzle flash,
light, smoke and brass, impacts, blood, straw, footprints and dust, bounces, grenades in flight, and the fire, smoke
and debris of a blast. A hidden shooter's tracer comes out of the fog where its path can first be seen (sampled every
0.5 m) — so near misses still streak past you. **Never hidden**: explosion and flashbang light, the shock ring, heat
haze, shake, scorch marks and smoke clouds. Marks that stay (blood, pools) made where the eye cannot see wait in the
decal queue until it sees the spot, so a pool in the fog does not give a kill away. Teammates' effects always show.

## Modules

| File | What |
| --- | --- |
| `client/systems/effects.ts` | `effectsSystem()`: subscribes to the sim events, runs the handlers, draws lights, shocks, decals, grenades, clouds, the arc and the post layers; `__echo.ext.effects` |
| `client/systems/effects-core.ts` | `FxEnv` (context, cosmetic RNG, decal queue, delayed jobs, stats, the fog-of-war rule `hidden()`, `budget()`), `TimedLights` (flash lights with a life, capped at `MAX_FX_LIGHTS`, explosions win), `TimedShocks` (rings, haze; `MAX_FX_SHOCKS`), `budgeted()` and `TIER` |
| `client/systems/effects-guns.ts` | Shots, casings, tracers, whizz, magazines. `TRACER_SPEED`, `FLASH_LIFE`, `DAY_LIGHT` |
| `client/systems/effects-impacts.ts` | Wall and floor impacts, bodies, dummies, droplet landings → decals, deaths, footsteps. `MAX_WALL_MARKS`, `WALL_MARK_LIFE` |
| `client/systems/effects-grenades.ts` | Grenade entities and shadows, trails, the predicted arc, bounces. `GRENADE_LOOK` |
| `client/systems/effects-blasts.ts` | HE, flashbang, afterimage capture, smoke clouds (`smokePuffs`, `smokeReach`, wisps). `SMOKE_PUFFS` |
| `client/systems/effects-post.ts` | `PostFx`: damage arcs, low HP, scope and scope push, whiteout, afterimage, screen flashes |
| `client/systems/effects-decals.ts` | `DecalQueue`: stamps sent once, bounded (pending 1024, prints 240, hidden 256), fading footprints (hold 5 s, fade 14 s, a `FadeLayer` rebuild every 0.5 s while they fade), marks held until seen |
| `client/systems/effects-palette.ts` | Colours and per-surface looks; `GUN_LOOK` (flash, light, kick, casing, magazine, smoke, tracer per gun) |
| `client/systems/effects-anchors.ts` | **Fallback** `muzzleAnchor` / `ejectAnchor` (see below) |
| `client/particles.ts` | The pool, extended (below) |
| `render/decals.ts`, `render/decal-layout.ts`, `render/glsl/decals.ts` | The decal map (below) |
| `render/glsl/particles.ts` | Particle shaders: new kinds, per-vertex light for soft stuff, the shared star shape |
| `render/glsl/post.ts` | Composite: damage arcs, low-HP edge, scope; shock fringe toned down |
| `render/glsl/entity-grenade.ts`, `entities-effects.ts` | The `grenade` entity shader (three kinds, roll, tumble, shadow mode) |

### Particles (`client/particles.ts`)

- New spawn options: `walls` (collide with the map: bounce off wall faces, land on crate tops, never through a
  covered roof; sub-stepped so nothing tunnels), `restitution` / `friction` / `slide` (a hop below 0.45 m/s stops
  and it slides, then **rests** and stops costing physics), `angle` + `spin` (oriented quads: casings, chips,
  magazines, wall marks), `fadeIn` / `fadeOut` in seconds (defaults keep the old twelfth / third of the life, so the
  world's motes look the same), `stamp` (report the landing through `takeLanded()` and die: blood droplets).
- `spawnTracer(x0, y0, z, dx, dy, length, speed, tail, width, color)`: a segment particle; `emit(p)`: a particle drawn
  for one frame only (smoke-cloud puffs, arc dots) behind the pool's; `setWorld(map)`; `free`; `peek(i)` (tests).
- A per-particle seed rides in the kind's fraction (`kind + seed × 0.9`), so shapes and spins differ.
- **Kinds appended** — glow: `Star` 4, `Tracer` 5, `Flame` 6; lit: `Casing` 4, `Slab` 5, `WallMark` 6, `Smoke` 7,
  `Brick` 8, `Flare` 9.
- Soft lit kinds (puff, mote, smoke) take their light **per vertex** (the sun reaching them and the sky, bounce and
  lamps round them), turned per pixel by the puff's round normal: big overlapping smoke is cheap and looks round.
  Small solid bits are lit per pixel (glints).

### Decal map (`render/decals.ts`)

World space, `DECAL_RES` = 16 texels per tile, RGBA8 premultiplied colour, read by `applyDecals()` for floors and
roofs. Two layers: the **permanent** marks (blood, pools, scorch, holes) and the map the scene reads = permanent +
**footprints**. Footprints never go into the permanent layer: a `FadeLayer` control stamp copies the permanent layer
back (a blit) and the live prints are drawn again at their current strength. New marks go into both. One instanced
draw per layer per frame, only for new stamps. `packStamps()` is pure (tested). Shapes: blood splat with droplets flung
along the shot, a lobed pool (stamped growing), scorch with streaks and a brown fringe, a floor bullet hole, a boot
print. `DECAL_KIND` appended: `FadeLayer` 5.

## Anchor contract (soldier ↔ effects)

`client/systems/effects-anchors.ts` exports `muzzleAnchor(soldier, weapon, aim?)` and `ejectAnchor(soldier, weapon,
aim?)` → `{ x, y, z, dirX, dirY, dirZ }`: the fallback (aim × `BARREL[weapon]` at `GUN_HEIGHT` 1.12 m; the port a
little behind the muzzle, throwing to the soldier's right, up and back). **At merge the lead can switch
`effects-guns.ts` to `client/rig/anchors.ts`** (same names; only its import changes). When the sim pulled the muzzle
in (a wall closer than 0.55 m), the flash sits at the sim's muzzle instead.

## Contract changes (for ARCHITECTURE.md)

- `render/frame-uniforms.ts` (append-only): `MAX_ARCS` = 4; `uArcs[MAX_ARCS]` (world angle toward the source, strength,
  0, 0) at the end of the layout; `packFrame` writes `view.post.arcs`.
- `render/frame.ts` (append-only): `PostParams.arcs?: DamageArc[]` and the `DamageArc` type.
- `client/post.ts` (defaults, append-only): `arcs: []` in `createPost`, cleared by `resetTransientPost`.
- `render/renderer.ts` (**one line**, lead's file): the lit particle program now uses `LIT_PARTICLE_VS` (it lights puffs
  and smoke per vertex), and the import next to it.
- `render/decals.ts`: `DECAL_KIND.FadeLayer` (control stamp); `DECAL_KIND` / `DECAL_RES` now live in
  `render/decal-layout.ts` (re-exported), so the stamp shaders import them without a cycle.
- `client/particles.ts`: kinds appended (above); `ParticleSpec` options appended; `Particles` gained methods.

## Shared edits outside the track's own files

- `src/render/renderer.ts` — the lit particle VS (2 lines).
- `src/render/frame-uniforms.ts`, `src/render/frame.ts` — appended fields only (above).

## Tuning knobs

`GUN_LOOK` (per gun: flash size and stretch, light power and reach, kick, shake, casing, magazine, smoke, tracer),
`FLASH_LIGHT`, `FLASH_SPRITE`, `TRACER_BRIGHT` / `TRACER_DIM`, `DUST` / `CHIPS` / `SPARKS` / `CHIP_COUNT` /
`FLOOR_BOUNCE` / `PRINT_STRENGTH` per surface (`effects-palette.ts`); `TRACER_SPEED`, `FLASH_LIFE`, `DAY_LIGHT`
(`effects-guns.ts`); `MAX_WALL_MARKS`, `WALL_MARK_LIFE`, the pool steps (`effects-impacts.ts`); `HE_LIGHT`, the ring,
haze and debris counts, `SMOKE_PUFFS`, `PUFF_ALPHA`, `PUFF_REACH` / `PUFF_SIZE` (`effects-blasts.ts`); `ARC_LIFE`,
`LOW_HP`, `SCOPE_PUSH`, `SCOPE_RADIUS` (`effects-post.ts`); `PRINT_HOLD`, `PRINT_FADE`, `REFADE_EVERY` and the caps
(`effects-decals.ts`); `THIN` (budget tiers), `MAX_FX_LIGHTS`, `MAX_FX_SHOCKS`, `PRIORITY` (`effects-core.ts`).

## Budgets

- Particles: every handler asks `fx.budget(pool, n, tier)`: as a pool fills, **cosmetic** bits (wisps, dust puffs,
  muzzle sparks) thin from 45 % and stop at 75 %, **normal** ones (impacts, blood, casings) from 65 % to 92 %,
  **vital** ones (explosions, bright tracers) from 88 %. Dropped counts are in `stats().dropped`.
- Lights: at most 10 effect lights (`MAX_FX_LIGHTS`; the weakest go first, explosions displace muzzle flashes, never the
  reverse); the FrameBuilder then keeps 16 by priority (muzzle 2, flash 4, explosion 6, above the lamps' 0).
- Shocks: at most 6 of the 8 slots (the world's noon haze takes up to 2). Wall marks: 160 live. Decals: bounded queues.
- A test runs a 3 v 3 bot firefight with two HEs in small pools (1500 glow, 900 lit): within every budget, no NaN,
  and the blasts still draw their fire.

## Debug and verification

- `__echo.ext.effects.stats()`: pool counts, live effect lights and shocks, decal queue counts, events seen, hidden,
  dropped, wall marks, arc dots and smoke puffs drawn last frame. `arc(x, y, lob?)`: where the local player's grenade
  would end up thrown at (x, y) (end, bounces, rested).
- Scenarios (`tools/scenarios/effects.ts`, helpers in `effects-kit.ts`; frames are taken right after the event they
  show, stepping tick by tick): `fx-burst` (§8 moment 1, with close-ups of the wall and the brass), `fx-guns`
  (Scattergun fan and hull, Longshot round, scope), `fx-impacts` (dummy straw, sandbag spurts, crate splinters, a body,
  blood landing, the dropped magazine), `fx-he` (§8 moment 2: the arc, the throw, frames across a blast in the L wall's
  corner, then one in the open), `fx-flash` (whiteout, afterimage, recovery), `fx-smoke` (0.5 s … gone), `fx-death`
  (the pool spreading), `fx-steps` (prints and their fade), `fx-night` (§8 moment 4). Each fails the run if an effect
  it expects never happened.
- Tests: `effects-particles` (casing bounce physics: lower hops, rest on the floor, off wall faces, no tunnelling at
  30 m/s and 0.1 s frames, crate tops, covered roofs, landings, tracers, per-frame particles, the motes' fade, seeds),
  `effects-decals` (packing and bounds, stamps once, bounded queues, footprint fade through `FadeLayer`, hidden marks),
  `effects-events` (event → effect for every event above), `effects-budget` (tiers, the light cap, the 3 v 3 + HE
  soak, fog of war, smoke size = `smokeExtent`).

## Notes for other tracks

- **soldier**: switch `effects-guns.ts`'s import to `client/rig/anchors.ts` once it lands; dead bodies are yours (the
  pool is stamped along `death.angle`, 0.4 m from where the soldier stood). Dropped weapons (`state.drops`) are yours.
- **world+light**: `applyDecals()` is unchanged. Wall faces do not read the decal map, so bullet holes on faces are
  lit particles standing on the face; from straight above a face is foreshortened, so they show best near the screen
  edges. A per-face atlas (PLAN's stretch goal) would need `scene.ts` to sample it.
- **ui**: the crosshair hit flash, hit markers and damage numbers are the HUD's; the damage arcs, whiteout and scope
  are here. `camera.scopePush` is driven by `effects-post.ts` from `s.scope`.
- **lead**: `renderer.ts` one-line change above. Screenshots in SwiftShader: a particle spawned by hand outside
  `advance()` has age 0 and is invisible until the next update (its fade-in).

## Open issues

- Muzzle-flash light is 2D (occlusion rows): palms and props do not shadow it (world track's open issue).
- Casings do not collide with soldiers or props (only the tile grid); they rest under a barrel's footprint.
- Bullet holes on wall faces are hard to see from straight above (see world+light note).
- Smoke-cloud puffs are not fogged (the cloud is seen from above, as CS2D draws smoke); HE smoke is.
- The HE is drawn as the sim's lowest point + its visual radius; very close to the camera centre the tumble
  foreshortening is the only 3D cue.
