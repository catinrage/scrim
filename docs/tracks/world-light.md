# world+light track — notes

M1 "The yard: world and light" (PLAN §3 *The look*, §7 M1). What the track built, the hooks it filled, the
contract changes the lead should fold into [ARCHITECTURE.md](../ARCHITECTURE.md), the tuning knobs, and what is left.

## What is in M1

**Dust Yard** (`src/maps/dust-yard.ts`, now `DEFAULT_MAP_ID`; the M0 test yard stays for tests). 64 × 48 tiles.
Spawns A (west) and B (east), each a paved square with three weapon racks (the spawn points stand on the paving:
legend `@` / `$`, since the built-in `A` / `B` stand on sand); three lanes between them:

- north: the **arcade** — covered paving, eight hanging lanterns, pillars every third tile with canvas awnings between
  them on the courtyard side (the "into the shade" walk), a crate stack and oil drums inside;
- middle: the sunlit **courtyard** — a paved square round the **well** with a palm beside it, more palms on the sand,
  the yard **floodlight** on a pole in the north-east (aimed across the yard), an L wall, low fieldstone walls,
  sandbags, crates and drums for cover, packed-earth paths;
- south: the dark covered **tunnel** under the south buildings, four tired lanterns hung beside its pillars (each
  pillar throws a shadow down the tunnel at night; dark stretches between the pools), a covered passage north into
  the yard at its middle, and open earth corridors joining it to both spawns.

South of the tunnel the training band: the **firing range** (a plank firing platform — the map's wood floor, so wood
footsteps play — round `RANGE` = (4.5, 39.5); dummies due east at 5, 10, 20 and 35 m, each in its own lane,
`RANGE.lanes` = y 37.5 / 41.5 / 38.5 / 40.5, so none stands in front of another from the platform's middle; a stone
line and a numbered sign at each distance, a sandbag berm and a corrugated-metal backstop; the platform is a
**lookout**, `MapDef.lookouts`: standing on it the camera leans 0.8 of the way to the cursor, up to 30 m,
`client/systems/lookout.ts`, so the 20 and 35 m dummies come on screen; `tests/world-range.test.ts`) and the **grenade yard** (wall-height corners and an L, crate stacks, low walls, drums). Bot waypoints in
every area. Corridors 2–4 tiles; `SPOTS` names the places the scenarios and tests use.

**Materials** (`render/glsl/materials*.ts`, height functions → finite-difference normals, as Sonic Sense builds its
flagstones):

| Surface | Look |
| --- | --- |
| sand | wind ripples (long windward slope, short lee, bent by noise, analytic gradient), broad dunes, coarse darker patches, dark grains in troughs, pebbles half sunk, paler drifts against walls |
| earth | dried-mud plates with cracks in patches, grit |
| paving / stone | Sonic Sense's slab layout (2 × 2 blocks in several bonds) in warm limestone with chipped, bevelled edges, worn hollows, cracks, sand in the joints; stone = smaller setts |
| edges | sand drifts over paving/earth edges from sandy neighbours and piles at wall bases |
| sandstone | ashlar courses, lime mortar, honeycomb weathering, sand-splashed footing, rain streaks, chipped convex corners, dark concave ones |
| plaster | lime plaster falling away to the ashlar in patches, roof-beam ends (vigas) under tall parapets |
| roofs | tall tops split into plots (mud plaster, lime wash, clay tiles) with ridges; parapet coping on every exposed edge; wall-height tops get coping stones |
| crates | frame, diagonal brace, planks with gaps, nails, a worn "this way up" stencil on some; two per wall-height stack |
| sandbags | stuffed pillows in running bond, one end tied, a stitched seam, burlap in fades and the odd olive bag; from above they run the berm's long way (counting only sandbag neighbours, two tiles out at half weight, so the backstop beside the berm does not turn a column sideways) |
| low walls | rough fieldstones in mortar |
| metal | corrugated, lapped and riveted, rusting up from the ground |

**Light** (`render/glsl/lighting*.ts`, one module for floors, walls, entities and lit particles):

- `sunShadow()` = roof (covered tiles: none) × `sunMarch()` × `casterShadow()`.
  - `sunMarch` (`lighting-sun.ts`): exact walk of the tile height field toward the sun, `SUN_STEPS` = 10 steps, each
    at least to the next tile and further when the wall-distance field says nothing tall enough is near (open sand
    clears in a few). Soft edges from 7 clearance samples at fixed fractions of the climb (+3 tail samples when the
    steps ran out), penumbra = clearance / (softness × distance): sharp at the wall base, wide at the tip. Where two
    blocks touch only at a corner (Dust Yard has four such corners by the west and east corridors), a ray passing
    between them is stopped, so no sliver of sun leaks through the seam.
  - `casterShadow`: props as analytic casters from the frame block (`uCasterA/B`, ≤ `MAX_CASTERS` = 16, culled on
    the CPU to those whose shadow reaches the view): cylinders (drums, the well, the floodlight pole, domes, vents)
    and palms (a leaning, tapering trunk + the crown, the same `palmFrond()` the palm entity draws, swaying with it).
- Sky and bounce: hemisphere (sky above, sunlit-ground bounce below) × wall-distance AO; under a roof less sky the
  deeper in and warm bounce through the openings.
- Point / cone / flash lights (`pointLights`, ≤ 16) each read their occlusion row (`lightShadow`): a hard stop at
  solids at least as tall as the light, and the shadow a lower solid throws beyond itself. It reads the two nearest
  texels (`texelFetch`) and blends their *shadows*: letting the sampler blend the texels would mix a low run with
  "nothing there" and draw a thin phantom shadow along the edge of every crate's shadow, out to the light's radius.
- Time of day (`client/sky.ts`): keys for night, dawn, morning, noon, afternoon, golden hour (18 h, default: 22°,
  orange sun, violet sky), dusk; any hour blends them (the sandbox slider is continuous). Night is a cold moon at 50°.
- Eye adaptation (`systems/sky.ts`): the eye opens up by up to 45 % under a roof by day, over about a second; not at
  all at night (fix round: it opened 11 %, which lifted the lantern-lit arcade above its golden-hour brightness).

**Occlusion rows** (`render/occlusion.ts` + `glsl/occlusion.ts`; CPU reference `client/sight.ts`; layout in
`render/occlusion-layout.ts`): 512 angles × 17 rows, RGBA16F, rebuilt per frame by one fullscreen pass (a DDA per
texel). Row 0 = the local eye, row 1 + i = light i (only lights with `shadows: true`; the FrameBuilder numbers them).
GPU and CPU agree texel for texel (the `occlusion` scenario: 0 of 2048 texels differ per row, worst 0.009 m).
(Heights round: row 0 is now a light's row from eye height and the rows count the light's own tile — the eye-row
layout, the fog's reading and "every solid blocks sight" below are superseded by [heights.md](heights.md).)

**Fog of war** (`glsl/lighting-fog.ts`, `systems/fog.ts`, `client/visibility.ts`): outside the eye's line of sight the
world is darker (50 %), mostly desaturated (85 %) and a little cooler (a grey, so it does not pass for a violet
or blue-grey sun shadow); a 150° forward focus cone dims what is behind the aim by 16 %.
Floors are judged against the floor reach, wall faces from the tile in front of them, low tops (crates, sandbags) by
the low-top reach, roofs and wall tops are always seen. `Visibility.canSee()` walks the same ray on the CPU.
`settings.fogOfWar` defaults to on.

**Props** (`render/glsl/entity-props*.ts`, `systems/props.ts`): drawn on a quad but ray-cast analytically (cylinders,
spheres, boxes, the crown), so tall props lean away from the screen centre like the walls, write true depth and are
lit at their true height (sun shadows, lamps, fog). Palms (swaying fronds, 11 per crown, leaning trunks with leaf
scars), lanterns (cap, cage, glowing glass, chain, halo), the floodlight (head, lens, arm, pole, foot), oil drums, the
well (stone ring, coping, dark water, timber frame, rope and bucket), weapon racks (a trestle with its gun), range
signs (seven-segment numbers), domes (glazed tiles) and vents on roofs, awnings (striped canvas, one colour per bay;
they turn see-through while the player, or a soldier the player can see, stands under them).

**Lamps** (`systems/map-lights.ts`): lanterns (steady, slight warm flicker; 40 % power by day), tired tunnel lanterns
(dimmer, with dips and stutters), the floodlight (a cone; on from golden hour, when it runs at 15 %, to dawn at full
power — the moon's elevation no longer switches it off at night). Every lamp casts shadows. Lanterns hang at 1.8 m,
clear below the 2.2 m covered roof (at 2.0 m their caps poked through the roof plane and caught the sun and moon),
with a 4.6 m reach, so by day lanterns four tiles apart leave soft pools in the arcade's shade. At night an arcade
lantern takes `LANTERN_NIGHT` (fix round: reach × 0.76, distance² falloff 1.1 instead of `LIGHT_FALLOFF` 0.35, power
× 1.8, eased in with the darkness): the pools stand apart with floor between them darker than by day (about 40 % of
a pool's peak on screen; at full power and day reach they overlapped into one flat wash brighter than by day), and a
muzzle flash visibly lights the room (the arcade's mean luma rises about a third, was 13 %). The tunnel's tired
lamps keep their reach. Seen from above a lantern
is a small dark cap in a ring of hot glass with a halo that blooms; its glow follows the lanterns' power by hour.

**Idle world** (`systems/ambience.ts`, `systems/sky.ts`): dust motes drifting on the wind, thickest at the arcade and
tunnel openings (lit particles, so they glow in sunbeams and vanish in shade; a settled population is spawned at once
after a teleport or restart; at night they fade to a quarter, or the moon turns them into a blue sprinkle), moths
round the lit lamps at night, heat haze over open sand at noon (up to 2 haze shocks), wind with slow gusts (palms,
motes).

## Contract changes (for ARCHITECTURE.md)

- `render/frame-uniforms.ts` (append-only, at the end): `MAX_CASTERS = 16`; `uWorld` (x: caster count), `uCasterA[16]`
  (base xy, top height, body radius), `uCasterB[16]` (kind 0 cylinder / 1 palm, seed, crown radius, sway). The
  render-contracts test now pins `uWorld - uSmoke` instead of the block's end.
- `render/frame.ts` (append-only): `SkyView.casters?: readonly CasterView[]` and the `CasterView` type.
- `render/occlusion-layout.ts` (new): `OCC_ANGLES`, `OCC_ROWS`, `OCC_FAR`, `EYE_SIGHT_MAX` (48 m), `SMOKE_SEE_INTO`
  (0.4 m), `SIGHT_STEPS`, `LOW_TOP_PASS`. **Row texel layout** — light rows: R hard reach (first solid at least as
  tall as the light), G/B start and end of the first lower-solid run, A its height. Eye row: R floor reach (first solid
  of any height, or 0.4 m into dense smoke — what `canSee()` tests), G low-top reach (the far edge of that solid's run
  when it is low), B = R, A = 0.
- `glsl/lighting.ts` now exposes `occRow(row, dir)` (the whole texel) besides `occReach`, `lightShadow(i, pos)`,
  `sunShadow(pos, n)`, `casterShadow(P)` + `gSkipCaster` (a prop set it to its base so it does not shadow itself),
  `visibility(p)`, `visibilityOf(p, top)`, `seenAt(p)`, `applyFog(col, p)`, `applyFogSurface(col, pos, n)`,
  `roofAt`, `coveredAt`, `coverDepth`, `wallAO`, `ambientLight`, `shade`.
- `glsl/materials.ts`: the hook is now `floorMat(p, tile, ti)` and `solidMat(isTop, pos, n, tile, ti)` (faces and tops
  in one call site each, for build speed) — `wallFaceMat` / `wallTopMat` are gone. `applyDecals(m, p)` unchanged.
- `sim/map-types.ts` (append-only): prop kind `sign`; `Marker.label` and `PropPlacement.label` (the parser passes it).
- `maps/index.ts`: Dust Yard registered; `DEFAULT_MAP_ID = "dust-yard"`.
- `client/settings.ts`: `fogOfWar` defaults to `true` (PLAN §12.3; the field is the ui track's, only the default
  changed).
- `client/sight.ts` (new): `marchReach`, `sightAlong` → `{ floor, top }`, `sightReach`, `canSeePoint`, `smokeCut`,
  `eyeRow`, `sampleRow`, `rowAngle`, `occlusionRows` — the semantics `sim/los.ts` should match (every solid blocks
  sight; smoke via `smokeExtent` + `SMOKE_BLOCKS_SIGHT`, seen 0.4 m into).

## Shared edits outside the track's own files

- `src/render/frame-uniforms.ts`, `src/render/frame.ts` — appended fields only (above).
- `tests/render-contracts.test.ts` — one assertion follows the appended layout.
- `src/client/settings.ts` — the `fogOfWar` default.

## Hook status

| Hook | Status |
| --- | --- |
| Occlusion rows | done (eye + every shadowed light) |
| Sun shadow ray march | done (+ prop casters) |
| Fog of war (renderer and `canSee`) | done; M6 adds hiding enemies (other tracks ask `canSee`) and sound pings |
| Materials | done; `applyDecals` stays the effects track's (M3) |
| Entity looks | palm, lamp, prop, roof-prop, awning |

## Tuning knobs

- `client/sky.ts` — the hour keys (`NIGHT`, `GOLDEN`, `DUSK`, `NOON`): elevation, azimuth (light from the north-west,
  shadows toward the lower right), sun, sky, ground bounce, covered ambient, softness, heat, exposure.
- `client/systems/sky.ts` — `SHADE_BOOST` (0.45), `ADAPT_TO_LIGHT` / `ADAPT_TO_DARK`, `HAZE_SHOCKS`.
- `client/systems/map-lights.ts` — `LAMP_POWER` (lantern 2.6, tired 1.9, floodlight 14), `LANTERN_DAY_POWER` (0.4),
  `LANTERN_NIGHT` (reach 0.76, falloff 1.1, gain 1.8: the arcade's lanterns at full night),
  `FLOOD_DAY_POWER` (0.15), `FLOOD_INNER` / `FLOOD_OUTER`; `sim/map-types.ts` `PROP_INFO` — lamp colour, reach
  (lantern 4.6 m) and height (lantern 1.8 m, floodlight 3.2 m); `systems/props.ts` `LANTERN_GLOW` (1.6).
- `client/systems/fog.ts` — `FOG_LOOK` (dim, desaturate, cool, focus angle and dim).
- `client/systems/ambience.ts` — `MOTE_RATE`, `AT_OPENINGS`, `MOTH_RATE`, colours.
- `client/world-props.ts` — palm height / crown / sway, lamp flicker; `glsl/palm.ts` — frond count and shape.
- `glsl/lighting-sun.ts` — `SUN_STEPS`, `SUN_SOFT_SAMPLES`, `SUN_TAIL_SAMPLES`.

## Debug and verification

- `__scrim.ext.world`: `stats()` (props drawn, casters, lamps requested, exposure, motes, moths, the fog eye),
  `props()`, `cpuRows(lights)` (the CPU occlusion texture for the last frame's eye and these lights).
- Scenarios (`tools/scenarios/world.ts`): `noon`, `golden` (courtyard, long shadows east, west yard, spawn A and its
  racks), `night` (arcade lanterns, floodlight yard, tunnel), `arcade` (into the shade: blazing sand → under an awning
  → adapted; fails if the eye does not adapt), `range`, `grenade-yard`, `overview` (whole map, golden / noon / night,
  fog off), `occlusion` (GPU rows vs CPU, frame timings). All run with no console errors.
- Tests: `world-map` (Dust Yard: closed borders, no sealed pockets, passages ≥ 2 wide, A* spawn to spawn, waypoints on
  floor and in every area, dummy distances and signs, berm + backstop, covered + lamp-lit arcade and tunnel, well and
  palms, grenade-yard cover, racks, prop placement), `world-sight` (what blocks the eye and a lamp, low-top reach,
  smoke, row layout, row sampling vs the exact ray on Dust Yard — under 3 % disagree, all on shadow edges —,
  `Visibility`), `world-lights` (lamp culling and schedules, the FrameBuilder budget with flashes, casters, flicker,
  sway, awnings, openings, eye adaptation), `world-sky` (presets, violet shadows, exposure, continuity).

## Performance

Measured only in SwiftShader (software GL, 4 CPUs), 1280 × 720: a golden-hour courtyard frame (8 lamps, 13 casters,
~150 motes) takes 1.4–2.7 s depending on the machine's load, of which the bare scene (ray cast, materials, sun march)
is ~1.3 s on a quiet machine; casters, lamps, fog and props add ~25 %. An A/B of the review fixes (two-texel lamp
shadows, the corner-seam test) against the commit before them, same machine and spots, showed no slowdown (night
arcade 2.28–2.31 s vs 2.35–2.42 s; golden courtyard 2.40–2.47 s vs 2.54–2.70 s). Shader builds (warm-up) 7–13 s. No real-GPU number yet: check 60 fps at 1080p in M6's
performance pass (adaptive resolution is the lead's). If the scene is too heavy: `SUN_STEPS` 8, fewer soft samples,
or bake the static sun term per hour (PLAN §10).

## Notes for other tracks

- **soldier (M2):** `finish()` already lights entities with sun (+ its shadows), sky, lamps and fog. For the soldier's
  sun shadow on the ground, either draw it in the soldier shader, or push a `CasterView` (kind 0) onto
  `out.sky.casters` after the world systems — the props system fills up to `MAX_CASTERS`, so reserving slots would need
  a smaller prop budget (ask).
- **effects (M3/M4):** a light with `shadows: true` gets an occlusion row; give flashes and explosions a `priority` so
  they beat lamps. A muzzle flash at 1 m passes over low solids (0.95 m) and throws their shadow; walls stop it.
  Explosions set higher pass over lower walls. Lit particles are already fogged and roofed.
- **ui (M6):** hours are continuous (`skyAt`, `darkness`); `settings.fogOfWar` toggles row 0 and `canSee`. The radar
  can draw the eye's row with `eyeRow()` / `sightAlong()`. `showOcclusion` has no overlay yet.
- **sim:** `sim/los.ts` should follow `client/sight.ts` (then `Visibility` can switch to it).

## Review pass (after the M1 report)

An adversarial look at every scenario (and 3–4× close-ups) found and fixed: sun leaking through the seam where two
tall blocks touch at a corner; a phantom shadow line along every lamp-shadowed crate edge (the sampler blended light
row texels) and bright teeth at the foot of lamp-shadowed walls; lantern caps poking through the covered roof plane
(sunlit / moonlit grey discs instead of lamps) and one flat wash of lantern light at night; sand holes through both
spawn squares (spawn markers on sand); a berm column laid sideways by the backstop beside it; a range shot that showed
two of the four dummies; motes turning into a blue sprinkle under the moon; racks too dark to read; and a CPU row
sampler that clamped where the texture wraps. Checked and fine: shadow lengths (a 2.2 m wall at 22° reaches 3.85 tiles
along each axis of the diagonal, 5.4 along it), penumbrae, violet golden-hour shadows, GPU = CPU occlusion rows.

## Open issues

- Sight and lamp shadows are 2D (occlusion rows): palms and other props do not block sight or lamp light; a light
  above a wall ignores the wall's height beyond the low-run shadow.
- Heat haze uses 2 of the 8 shock slots at noon.
- No occlusion-row debug overlay (`settings.showOcclusion`) yet; no flashlights (M6, cone lights are supported).
- Paving slabs follow the tile grid (Sonic Sense's layout); fine at play zoom, regular up close. Hairline cracks on
  slabs are smooth curves (they read as hairs at 4× zoom; invisible at play zoom).
- At noon an unseen wedge behind a low wall can still pass for a long shadow at a glance (noon shadows are grey too),
  even with the greyer fog look; at golden hour grey fog and violet shadows stay apart. Playtest; the knobs are in
  `FOG_LOOK`.
- At night the tunnel between its lamp pools is black (no moon under the roof, as intended for M6's flashlights); the
  local soldier needs its own rim light there (soldier track).
- For the lead: `glsl/common.ts` still documents `uOcclusion` as R16F; it is RGBA16F (layout in
  `render/occlusion-layout.ts`). The ARCHITECTURE hook table still names `wallFaceMat` / `wallTopMat` (now
  `solidMat`) and says the eye row is M6 (done in M1).
