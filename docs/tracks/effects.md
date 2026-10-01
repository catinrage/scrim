# Effects track — every visual effect, decals and the post layers (M3/M4)

PLAN §3 "Effects catalogue" (the "What you see" column), the decal map, the new post layers (§3 Post-processing, §7
M3/M4), driven by `ctx.sim.events` the way Sonic Sense's `game/effects.ts` is. What the track built, the hooks it
filled, the contract changes the lead should fold into [ARCHITECTURE.md](../ARCHITECTURE.md), the tuning knobs, and
what is left.

## What you see

| Event | Effect |
| --- | --- |
| `shot` | A muzzle flash at the rig's drawn muzzle: an emissive star of flame tongues, the long one forward (lit kind `Flare`, so it keeps its colour on sunlit sand) — deep orange tips, orange-yellow tongues, white only in the small core — dimmer by day so its bloom does not haze it white, and a faint additive star over it for the bloom (stronger at night); a few sparks; a warm **shadow-casting flash light** for 60 ms (priority over lamps; at night all of its power, so one shot lights a dark room; by day half of it as a broad, flat wash — `DAY_FALLOFF` 0, `DAY_REACH` +80 % — the only light that reads against the sun, so each flash throws the palm's shadow across the golden sand, PLAN §8.1; lights carry their own falloff since the fix round, `LightView.falloff` → `uLightD`); a smoke wisp off the muzzle; the local player's **camera kick** back along the shot and a little shake, per weapon; **brass** thrown to the right out of the rig's ejection port (a shotgun hull 0.32 s later on the pump, the Longshot's case 0.5 s later on the bolt) |
| `bullet` | A **tracer on every bullet**, from the drawn muzzle (where the flash is) to where the bullet stopped, at the height it struck (a wall face, a low wall's face, a body, the floor at the end of the range): its head flies at 300 m/s (`TRACER_SPEED`, client/tracer.ts), stops at the impact and lets its tail catch up; the streak is the bolt plus what the head flies in one real 60 fps frame (`TRACER_BLUR`: 5 m at 1×, so it runs on unbroken from frame to frame and is still there, touching what it hit, in the frame the hit shows; at 0.25× it shortens to the bolt). Two layers: an **emissive core** (lit kind `Tracer`, drawn over the scene so it holds its orange on sunlit sand: deep orange edges, orange-yellow flame, a yellow-white middle and head) and a **glow halo** (glow kind `Tracer`) that is faint by day and blooms at night. The sim's tracer round (every 3rd for the carbine and sidearm) is brighter, wider and longer (a 2.6 m bolt, 1.9 m for the rest); pellets stay short and thin even on a tracer shot (a little hotter); by day the halo keeps 0.6 of its glow (`TRACER_HALO_DAY`) |
| impacts, hits | Everything a bullet strikes (sparks, dust, chips, holes, blood, straw, the pool) shows **when its tracer gets there** (`FxEnv.whenTracerArrives`: distance from the drawn muzzle / `TRACER_SPEED`), not when the instant sim bullet lands — and so does what the hit means elsewhere (`TracerClock`, client/tracer.ts, on the same clock: game seconds added up frame by frame, as the tracer particle ages): the target's flinch and fall and the gun it lets go of (soldiers), the hit marker and its tick, the damage number, the kill-feed row, a name tag's health and the thud of the fall; when an enemy hits the local player, the damage arc and its kick, the low-HP drain and "down" (`ShownVitals`, client/shown-vitals.ts), the HUD's health and the hurt sound wait too. Knife and blast hits show at once; a near miss's flinch and whizz come as its tracer streaks past; the shooter's own kick never waits |
| `whizz` (local) | A flinch (a small kick away from where the round passed, a touch of shake) as that round's tracer streaks past, the tracer drawn bright |
| casings | Lit, oriented brass cylinders that tumble, bounce on the floor (bouncy on stone, dead on sand) and off wall faces, land on crate tops, slide and rest, glint in the sun and in lamps (cylinder normal, specular), and stay 14–20 s |
| `reload` `magOut` | The magazine falls out of the drawn gun's well (just under the rig's ejection port; lit `Brick`), bounces once or twice and lies ~28 s |
| `impact` wall | Sparks off stone and metal (a streak off glancing hits), a dust puff in the wall's colour, chips that fall and bounce (splinters off crates, sand out of sandbags), and a **bullet hole** in the face (the wall-face decal layer, below: dark pit, pale chipped ring in the chips' colour, cracks; it stays, lit, shadowed and hidden with the wall; on both faces near their join). A round into a palm's trunk or a pole keeps the old hole particle standing on it (lit `WallMark`; 160 at most, 45 s each) |
| `impact` floor | A spray of sand or earth thrown forward, or stone dust and a few sparks and chips; a small mark in the decal map |
| `hit` body | Blood mist out of the far side and droplets flung along the blow that **land as blood decals** where they fall (particles report their landing); the local player gets a **damage arc** toward the source. A bullet's hit on a soldier also **splashes the wall behind the body** (below) |
| blood on walls | The spray out of the exit wound (`client/wall-splash.ts`): from the far side of the body along the blow, its axis falling 0.08 m per m, in a cone (per gun), traced by a fan of 30 probe lines under the one line rule up to 1.9 m behind the body. A wall or tall block's **face** takes a spatter centred where the cone's axis meets it: fine mist, a thick core close up, drops stretched by their own impact angle with tails pointing the way they flew, the whole pattern stretched along a slanting shot; a low block's face only where the line is below its top, and what comes down on its top leaves drops there (never a wall's top); a nearer low block shadows the foot of the wall behind it. **Drips** run down the face over 1.2 s, the blood that ran down **gathers on the floor at the wall's foot** (`BloodFoot`, a straight edge at the wall), and the marks **dry** darker and browner (to about half their red) over 20 s (drying stamps). Bigger and denser for the Longshot, a fine spray per Scattergun pellet, fewer drops the farther the wall. Shown when the tracer arrives; out of the eye's sight the marks wait in the decal queue, already dry |
| `hit` / `death` dummy | Straw and a puff of hay dust |
| `death` soldier | A **blood pool** that spreads smoothly under the body (where it falls, along the killing blow, on the floor it lies on, stopping 0.3 m short of a wall) over 4.6 s: drawn live every frame as a `pool` entity that draws exactly what the decal map will hold (the same shape at the map's texel centres, lit and fogged like the floor), then baked once, invisibly. When a blast shoves the body so its bleeding point moves > 0.3 m (slid, flung or spun), the pool stops as it is, blood is **smeared** along the way it slid on the floor (`BloodSmear`), drops fall while it flies, and a pool 0.6 the size spreads where it rests (`client/blood-pool.ts`; the soldier system publishes where each fallen body lies, `client/rig/fallen.ts`) |
| `step` | A **footprint** that fades (sand, earth; faint on stone; left and right feet), and a dust puff when running on sand or earth |
| grenades | **SDF grenades** (`grenade` entity): the HE an olive egg in a frag grid with the spoon and ring, the flashbang a pale steel tube with a black band and vents, the smoke a green-grey canister with a cream band; tumbling end over end in flight, rolling across their axis on the ground, a soft **shadow** thrown along the sun (longer and fainter the higher it flies), a faint trail in flight |
| holding a grenade | The **predicted arc** (`predictArc` from the sim) as dots, faint before the pin is out and bright once it is; rings at the bounces and at the landing, in the grenade's colour |
| `bounce` | Sparks off stone and metal, dust off sand and earth, by impact speed |
| `explode` | **Soot on the wall faces** within 1.9 m in front of it that it reaches (the face layer: a black heart over the blast climbing the wall in streaks). A white-hot flash at the heart, then a **fireball of balls of flame drawn over the scene** (lit kind `Fire`, so they hold their colour by day) that boil out and up and cool from white through yellow and orange to a sooty red as they fade, with glow licks over them for the bloom (strong at night only); **lit smoke** boiling up as the fire dies (lit by the fire's glow, then the sun), a **shockwave ring warping the screen** (shock pass) and a faint glowing ring, a **ground dust ring** of pale dust racing out along the floor, bouncing **debris**, embers, a **scorch** decal on the floor it was made on, a **big shadowed light** flash (walls and crates throw long shadows away from it) plus a lingering fire glow, **heat haze** for 3.4 s, a **heavy shake** and kick by distance, a short warm screen flash when close. Fire, smoke and dust stop at walls |
| `flash` | A white shadowed light, a pop of sparks and white smoke, a shake; a short white screen flash nearby |
| `blind` (local) | The **whiteout** follows the sim's `flashBlind` every frame; the frame of the bang is frozen as the **afterimage**, which shows through as the white fades |
| `smoke` | A **thick lit cloud** recomputed every frame from `smokeExtent()` (28 seeded puffs turning slowly, spread and sized by the current radius, opacity by density), so it swells for 2 s, holds and thins exactly as the sim's line of sight and the fog of war do; wisps curl off its edge downwind; the canister lies at its heart hissing out its first seconds |

Post layers from the local soldier (`effects-post.ts`): **damage arcs** (one per recent blow from a different
direction, up to 4, fading over 0.9 s; the strongest also drives `damage` / `damageDir`), **low-HP** desaturation
below 45 HP with a heartbeat that quickens as it falls (and full drain while dead), the **sniper scope** mask round the
aim point (a lens rim, a fine cross with a gap and stadia ticks) with the camera pushed along the aim (7 / 12 tiles
per level) and the **line of fire** kept through the black (a dim lane, `SCOPE_LANE` 0.45 m each side, from the
shooter to the circle, so a body in the way reads; name tags and damage numbers show only through the circle or the
lane, `scopeShows` in client/post.ts), the **flashbang whiteout and afterimage**, and short **screen flashes** from blasts close by. The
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
| `client/systems/effects.ts` | `effectsSystem()`: subscribes to the sim events, runs the handlers, draws lights, shocks, decals, grenades, clouds, the arc and the post layers; `__scrim.ext.effects` |
| `client/systems/effects-core.ts` | `FxEnv` (context, cosmetic RNG, decal queue, delayed jobs, stats, the fog-of-war rule `hidden()`, `budget()`), `TimedLights` (flash lights with a life, capped at `MAX_FX_LIGHTS`, explosions win), `TimedShocks` (rings, haze; `MAX_FX_SHOCKS`), `budgeted()` and `TIER` |
| `client/systems/effects-guns.ts` | Shots, casings, tracers, whizz, magazines. `TRACER_SPEED`, `FLASH_LIFE`, `DAY_LIGHT` |
| `client/systems/effects-impacts.ts` | Wall and floor impacts, bodies, dummies (shown when the tracer arrives: `tracerDelay`), droplet landings → decals, deaths, footsteps. `MAX_WALL_MARKS`, `WALL_MARK_LIFE` |
| `client/systems/effects-grenades.ts` | Grenade entities and shadows, trails, the predicted arc, bounces (sizes and colours: the thrown item's `GrenadeLook`, client/looks, since P7a) |
| `client/systems/effects-blasts.ts` | HE, flashbang, afterimage capture, smoke clouds (`smokePuffs`, `smokeReach`, wisps). `SMOKE_PUFFS` |
| `client/systems/effects-post.ts` | `PostFx`: damage arcs, low HP, scope and scope push, whiteout, afterimage, screen flashes |
| `client/systems/effects-decals.ts` | `DecalQueue`: stamps sent once, bounded (pending 1024, prints 240, hidden 256), fading footprints (hold 5 s, fade 14 s, a `FadeLayer` rebuild every 0.5 s while they fade), marks held until seen |
| `client/wall-splash.ts`, `wall-splash-marks.ts` | Pure: the spray's probe fan, the pattern on each plane of faces it meets (`planSplash`, `SPLASH`; per gun its look's `GunLook.splash` since P7a), drips and the foot pool (`planDrips`, `footOf`) |
| `client/systems/effects-wall-blood.ts` | A hit's splash → face stamps (spatter, growing drips, drying steps `DRY_STEPS`), the foot pool, drops on low tops; `WALL_BLOOD`, `DRIED` |
| `client/face-marks.ts`, `client/systems/effects-wall-marks.ts` | Bullet holes (`holeMark`) and blast soot (`sootMarks`, `SOOT`) on faces, and their stamps |
| `client/blood-pool.ts`, `client/systems/effects-pools.ts` | The pool under the dead: `poolGrowth`, `onFloor`, `Bleed` (the move rule: bake, smear, drops, a new pool; `POOL`), the live `pool` entities and the one-time bake (`Pools`) |
| `client/systems/effects-palette.ts` | Colours and per-surface looks (per gun, the flash, light, kick, casing, magazine, smoke and tracer are its look's `GunLook`, client/looks, since P7a) |
| `client/particles.ts` | The pool, extended (below) |
| `render/decals.ts`, `render/decal-layout.ts`, `render/glsl/decals.ts` | The decal map (below) |
| `render/face-decals.ts`, `face-slots.ts`, `face-layout.ts`, `glsl/face-decals.ts` | The wall-face decal layer (below) |
| `render/glsl/pool.ts`, `entity-pool.ts` | The pool's shape (shared by its stamp and its live entity) and the live pool |
| `render/glsl/particles.ts` | Particle shaders: new kinds, per-vertex light for soft stuff, the shared star shape |
| `render/glsl/post.ts` | Composite: damage arcs, low-HP edge, scope; shock fringe toned down |
| `render/glsl/entity-grenade.ts`, `entities-effects.ts` | The `grenade` entity shader (three kinds, roll, tumble, shadow mode) |

### Particles (`client/particles.ts`)

- New spawn options: `walls` (collide with the map: bounce off wall faces, land on crate tops, never through a
  covered roof; sub-stepped so nothing tunnels), `restitution` / `friction` / `slide` (a hop below 0.45 m/s stops
  and it slides, then **rests** and stops costing physics), `angle` + `spin` (oriented quads: casings, chips,
  magazines, wall marks), `fadeIn` / `fadeOut` in seconds (defaults keep the old twelfth / third of the life, so the
  world's motes look the same), `stamp` (report the landing through `takeLanded()` and die: blood droplets).
- `spawnTracer({ x0, y0, z0, x1, y1, z1?, speed, tail, width, color, alpha?, kind? })`: a segment particle in either
  pool (glow `Tracer` halo, lit `Tracer` core); the head's height goes linearly from z0 to z1 along the path;
  `emit(p)`: a particle drawn for one frame only (smoke-cloud puffs, arc dots) behind the pool's; `setWorld(map)`;
  `free`; `peek(i)` (tests); `takeLanded()` hands out a list that stays valid until the next call (no garbage).
- A per-particle seed rides in the kind's fraction (`kind + seed × 0.9`), so shapes and spins differ.
- **Kinds appended** — glow: `Star` 4, `Tracer` 5, `Flame` 6; lit: `Casing` 4, `Slab` 5, `WallMark` 6, `Smoke` 7,
  `Brick` 8, `Flare` 9, `Tracer` 10 (a tracer's emissive core), `Fire` 11 (a boiling ball of flame, emissive, cooling
  as it fades; its colour's red channel is its brightness).
- Emissive colours are chosen through the tone curve: green saturates early under ACES, so an HDR "yellow" of
  (1, 0.6, 0.15) × 3 shows near-white; orange wants green at ~0.12–0.3 of red (see the Fire, Tracer and Flare ramps).
- Soft lit kinds (puff, mote, smoke) take their light **per vertex** (the sun reaching them and the sky, bounce and
  lamps round them), turned per pixel by the puff's round normal: big overlapping smoke is cheap and looks round.
  Small solid bits are lit per pixel (glints).

### Decal map (`render/decals.ts`)

World space, `DECAL_RES` = 16 texels per tile, RGBA8 premultiplied colour, read by `applyDecals()` for floors and
roofs. A stamp with a surface height (`DecalStamp.z`) marks only the texels of tiles whose ground is at that height
(the stamp shader reads the tile texture), so a blast at the foot of a wall does not scorch the wall's top and a
droplet on a crate top stays on the crate; every mark the effects make carries one. Two layers: the **permanent** marks (blood, pools, scorch, holes) and the map the scene reads = permanent +
**footprints**. Footprints never go into the permanent layer: a `FadeLayer` control stamp copies the permanent layer
back (a blit) and the live prints are drawn again at their current strength. New marks go into both. One instanced
draw per layer per frame, only for new stamps. `packStamps()` is pure (tested). Shapes: blood splat with droplets flung
along the shot, a lobed pool (stamped growing), scorch with streaks and a brown fringe, a floor bullet hole, a boot
print. `DECAL_KIND` appended: `FadeLayer` 5, `BloodFoot` 6 (blood at a wall's foot: stamped on the face's plane, the
half in the wall dropped), `Face*` 7–10 (face stamps), `BloodSmear` 11. A pool is now one stamp (`glsl/pool.ts`: thick
and dark in the middle, a thinner rim), baked when it stops spreading.

### Wall-face decal layer (`render/face-decals.ts`)

The decal map covers floors and roofs; wall faces have their own layer. An **atlas** of 192 slots (RGBA8
premultiplied, 2048 × 864), each one face of a solid tile — 1 m across × 3 m (`MAX_TILE_HEIGHT`) at 64 × 48 texels
per metre — and a **lookup** texture with a texel per tile and a channel per side (−x, +x, −y, +y: slot + 1, 0 none).
A face takes a slot only when first marked (`FaceSlots.acquire`); when all are taken the face marked least recently
is wiped (a scissored clear) and its slot reused; a restart clears it all. A face stamp (`DecalStamp.face`: tile,
side, the quad drawn in face metres — u across from the tile's edge, z up — and twelve shape parameters) is one
instanced quad drawn into its face's slot, once, when new: `FaceSpatter`, `FaceDrip`, `FaceHole`, `FaceScorch`
(`glsl/face-decals.ts`). A stamp with `face.dry` darkens what lies under its shape instead (a multiply by its colour,
alpha kept) and never takes a slot. The scene shader (`applyFaceDecals`, where it shades a face) fetches the lookup
texel and samples the atlas only for marked faces. Textures on units 9 and 10 (`TEX_UNIT.faceSlots`, `faceAtlas`).
Cost (1080p golden fight, one GPU session, alternating rounds): +0.013 ms on a 1.12 ms scene pass with no marks,
+0.009 ms more with every face in view marked.

## Anchors (soldier ↔ effects)

The effects read the soldier track's `client/rig/anchors.ts` (`muzzleAnchor`, `ejectAnchor`: the drawn gun's muzzle
and port from the live pose, draw scale included; the ready hold without one). The effects track's fallback
(`effects-anchors.ts`) is gone. When the sim pulled the muzzle in (a wall closer than 0.5 m), the flash and the
tracers start at the sim's muzzle instead. Each shot's muzzle is kept (`FxEnv.muzzles`) for its bullets' tracers and
the tracer delay of what they strike.

## Contract changes (for ARCHITECTURE.md)

- `render/frame-uniforms.ts` (append-only): `MAX_ARCS` = 4; `uArcs[MAX_ARCS]` (world angle toward the source, strength,
  0, 0) at the end of the layout; `packFrame` writes `view.post.arcs`.
- `render/frame.ts` (append-only): `PostParams.arcs?: DamageArc[]` and the `DamageArc` type.
- `client/post.ts` (defaults, append-only): `arcs: []` in `createPost`, cleared by `resetTransientPost`.
- `render/renderer.ts` (**one line**, lead's file): the lit particle program now uses `LIT_PARTICLE_VS` (it lights puffs
  and smoke per vertex), and the import next to it.
- `render/decals.ts`: `DECAL_KIND.FadeLayer` (control stamp); `DECAL_KIND` / `DECAL_RES` now live in
  `render/decal-layout.ts` (re-exported), so the stamp shaders import them without a cycle.
- `client/particles.ts`: kinds appended (above); `ParticleSpec` options appended; `Particles` gained methods;
  `spawnTracer` takes a `TracerSpec`.
- `render/frame.ts` (append-only): `DecalStamp.z?` (surface height); `render/decals.ts` packs it in the stamp's last
  float (−1: any) and binds the tile texture while stamping.

## Shared edits outside the track's own files

- `src/render/renderer.ts` — the lit particle VS (2 lines).
- `src/render/frame-uniforms.ts`, `src/render/frame.ts` — appended fields only (above; `DecalStamp.z` in this round).

## Tuning knobs

`GUN_LOOK` (per gun: flash size and stretch, light power and reach, kick, shake, casing, magazine, smoke, tracer),
`FLASH_LIGHT`, `FLASH_SPRITE`, `TRACER_LOOK` (bright / plain / pellet: tail, core and halo widths, colours),
`TRACER_HALO_DAY`, `DUST` / `CHIPS` / `SPARKS` / `CHIP_COUNT` /
`FLOOR_BOUNCE` / `PRINT_STRENGTH` per surface (`effects-palette.ts`); `TRACER_SPEED`, `FLASH_LIFE`, `DAY_LIGHT`, `FLASH_DAY`, `FLASH_BLOOM_DAY`
(`effects-guns.ts`); `MAX_WALL_MARKS`, `WALL_MARK_LIFE`, the pool steps (`effects-impacts.ts`); `HE_LIGHT`, `FIRE_GLOW`, `HE` (fire, flames, smoke, dust ring,
debris, embers counts), the ring and haze, `SMOKE_PUFFS`, `PUFF_ALPHA`, `PUFF_REACH` / `PUFF_SIZE` (`effects-blasts.ts`); `ARC_LIFE`,
`LOW_HP`, `SCOPE_PUSH`, `SCOPE_RADIUS` (`effects-post.ts`); `PRINT_HOLD`, `PRINT_FADE`, `REFADE_EVERY` and the caps
(`effects-decals.ts`); `THIN` (budget tiers), `MAX_FX_LIGHTS`, `MAX_FX_SHOCKS`, `PRIORITY` (`effects-core.ts`).

## Budgets

- Particles: every handler asks `fx.budget(pool, n, tier)`: as a pool fills — of what it may hold now, the graphics
  quality's budget (`Particles.limit`), not its capacity — **cosmetic** bits (wisps, dust puffs, muzzle sparks) thin
  from 45 % and stop at 75 %, **normal** ones (impacts, blood, casings) from 65 % to 92 %, **vital** ones
  (explosions, bright tracers) from 88 %. Dropped counts are in `stats().dropped`.
- Lights: at most 10 effect lights (`MAX_FX_LIGHTS`). The lights that linger (longer than 0.75 s: a fire's glow, a
  blast's burning bits) hold 8 of the slots at most (`MAX_LINGERING`; the bits one fewer, kept for the next blast's
  glow), decided as each is spawned: a mortar shell lights 6 of its 9 bits, the others burn without a light. So no
  light is put out before its time, and a flash always finds a slot: a free one, or with every slot taken the
  weakest flash's (the lowest priority, then the dimmest now), never a lingering light's. The FrameBuilder then keeps
  the quality's light budget (16 on High) by priority: a blast's burning bits 1, muzzle 2, flash 4, explosion 6, above
  the lamps' 0 — the bits are the first to go there.
- Shocks: at most 6 of the 8 slots (the world's noon haze takes up to 2). Wall marks: 160 live. Decals: bounded queues.
- A test runs a 3 v 3 bot firefight with two HEs in small pools (1500 glow, 900 lit): within every budget, no NaN,
  and the blasts still draw their fire (lit `Fire` and glow flames). The `fx-soak` scenario does it in the browser
  on Dust Yard (`?ai=1&bots=3v3`): pools peaked at 59 glow / 882 lit of 6000, nothing dropped, worst tick (sim, bots,
  effects, particles) 17 ms in SwiftShader.
- **No garbage per frame**: what is redrawn every frame (smoke puffs, the per-frame particles, screen-warp views,
  damage arcs, grenade entity parameters, the landings list, the decal queue) reuses its objects; the predicted
  throw runs again only when the thrower, the aim or the grenade changes (a test pins the reuse).

## Debug and verification

- `__scrim.ext.effects.stats()`: pool counts, live effect lights and shocks, decal queue counts, events seen, hidden,
  dropped, wall marks, arc dots and smoke puffs drawn last frame. `arc(x, y, lob?)`: where the local player's grenade
  would end up thrown at (x, y) (end, bounces, rested).
- Scenarios (`tools/scenarios/effects.ts`, helpers in `effects-kit.ts`; frames are taken right after the event they
  show, stepping tick by tick): `fx-burst` (§8 moment 1, with close-ups of the wall and the brass), `fx-guns`
  (Scattergun fan and hull, Longshot round, scope), `fx-impacts` (dummy straw, sandbag spurts, crate splinters, a body,
  blood landing, the dropped magazine, a blow from the east — it fails unless the damage arc points east — and the
  low-HP drain), `fx-he` (§8 moment 2: the arc, the throw, frames across a blast in the L wall's corner, then one in
  the open; the rifle is carried while the grenade flies so no arc sits over the blast), `fx-flash` (whiteout,
  afterimage, recovery), `fx-smoke` (0.5 s … gone), `fx-death` (the pool spreading), `fx-steps` (prints and their
  fade), `fx-night` (§8 moment 4, then a shot in the dark yard whose flash light throws a crate stack's shadow),
  `fx-soak` (`effects-soak.ts`, above), `fx-tracer` (`effects-tracer.ts`: every frame of a 24 m shot at Viper and
  of a four-round burst, by day and by night, at 1× and 0.25×; it logs the frame the hit showed in), `blood-walls`
  (`effects-blood.ts`: Viper against a sandstone wall, a crate stack and a low wall, carbine square on and at a
  slant, Longshot, Scattergun, day and night; frames as each round leaves and lands, as the drips run, dried; low
  close-ups; a burst and an HE into a clean wall for the holes and soot), `blood-pools` (`effects-pools.ts`: a pool
  every 0.25 s, the frames either side of its bake compared pixel by pixel, a corpse thrown by an HE). Each fails
  the run if an effect it expects never happened.
- Tests: `effects-particles` (casing bounce physics: lower hops, rest on the floor, off wall faces, no tunnelling at
  30 m/s and 0.1 s frames, crate tops, covered roofs, landings, tracers, per-frame particles, the motes' fade, seeds),
  `effects-decals` (packing and bounds, stamps once, bounded queues, footprint fade through `FadeLayer`, hidden marks),
  `effects-events` (event → effect for every event above; a tracer leaves the drawn muzzle and stops at the impact's
  height; impacts wait for their tracer; the scorch keeps to its floor), `effects-budget` (tiers, the light cap, the
  3 v 3 + HE soak, fog of war, smoke size = `smokeExtent`, no garbage per frame), `effects-wall-splash` (which wall
  and face the spray marks, where, how far behind the body counts, the low-block height rule, the shadow of a nearer
  low block, the slant, per gun, drips and the foot pool, drying), `effects-face-decals` (the atlas layout, slots
  taken, kept and given up oldest first, packing, holes and soot placement), `effects-blood-pool` (the growth curve,
  the one bake, the move rule: bake as it is, smear where it slid not where it flew, drops, a smaller pool on the
  floor short of walls, spins count).

## Notes for other tracks

- **soldier**: `client/systems/soldiers.ts` publishes where each fallen body lies (`client/rig/fallen.ts`: the pelvis
  at rest and the blast's carry, keyed by soldier and death count) so its blood follows it. Two things seen while
  testing, left to the soldier track: a body shot against a wall is laid 1.46 m along the blow, into the wall, where
  it vanishes; and a kept corpse is judged by the fog of war at its rotated "stand" point, which can sit behind a palm
  trunk while the body is in plain view (it then disappears on respawn).
- **soldier**: the effects use `client/rig/anchors.ts` (done). A magazine-well anchor would let the dropped magazine
  leave the well exactly (it starts under the port now). Dead bodies are yours (the pool is stamped along
  `death.angle`, 1 m from where the soldier stood: under the torso as `rig/death.ts` lays it, `POOL_ALONG`). Dropped weapons (`state.drops`) are yours. Tests that publish
  poses leave them in the module table: the effects harness clears it (`clearPoses()`).
- **audio**: impacts now show when their tracer arrives (up to half a second after the sim's event at 40 m); the
  impact sounds still play at the event.
- **world+light**: `applyDecals()` is unchanged. Wall faces read the face atlas (`applyFaceDecals`, one line in
  `scene.ts`, the chunk in `glsl/face-decals.ts`); from straight above a face is foreshortened, so its marks show
  best near the screen edges (the blood at a wall's foot is on the floor for that reason).
- **ui**: the crosshair hit flash, hit markers and damage numbers are the HUD's; the damage arcs, whiteout and scope
  are here. `camera.scopePush` is driven by `effects-post.ts` from `s.scope`.
- **lead**: `renderer.ts` one-line change above; `DecalStamp.z` appended to `frame.ts`. Screenshots in SwiftShader: a particle spawned by hand outside
  `advance()` has age 0 and is invisible until the next update (its fade-in).

## Open issues

- Muzzle-flash light is 2D (occlusion rows): palms and props do not shadow it (world track's open issue).
- Casings do not collide with soldiers or props (only the tile grid); they rest under a barrel's footprint.
- Bullet holes and blood on wall faces are hard to see from straight above (a face is foreshortened near the screen
  centre); the floor mark at a wall's foot carries the splash there. The atlas has no mip levels: a strongly
  foreshortened face with fine spatter can shimmer a little while the camera moves.
- The face atlas holds 192 faces; in a long session the oldest-marked faces lose their marks.
- Smoke-cloud puffs are not fogged (the cloud is seen from above, as CS2D draws smoke); HE smoke is.
- The HE is drawn as the sim's lowest point + its visual radius; very close to the camera centre the tumble
  foreshortening is the only 3D cue.
- Impact sounds (audio) play at the sim's event, a little before the tracer and the sparks arrive at long range.
- The first frame of an HE in the open (≈ 50 ms) is a bright yellow-white ball about 2.5 m across (the flash light on
  the floor plus the white-hot fire); it turns orange within a few frames.
- The dust puffs of impacts and the HE's dust ring are lit like the ground they rise from, so on bright sand they read
  mostly by their shading and motion.
