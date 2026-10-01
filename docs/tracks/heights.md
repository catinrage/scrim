# Heights round — one 2.5D line rule

The user's report, with two screenshots of a low solid (0.95 m) beside a crate:

> there are some elevated blocks where the player can't pass, but it can see through it, throw stuff through it and
> even the flashlight goes through — but shooting through it does not work, and I think it's a bug.
> Also the flashlight's light sometimes gets blocked by that box's shadow.

Before: movement was blocked (right), grenades flew over (right, real 2.5D physics), the fog of war partly saw over low
tops, lamps and flashlights lit over them, but hitscan bullets and the bots' line of sight treated every solid height
as a full wall (PLAN §3 "Scale": "all blocking movement, bullets and sight in the sandbox").

**The lead's decision: one rule for every line.** A line — a bullet, a blade, a line of sight, a blast, light — is
blocked by a solid tile only where the line's height at that tile is below the tile's top. Movement and grenade flight
are unchanged. The sim half comes first (below); the client half — what the player sees: bodies, effects, the fog of
war, the radar, light rows — follows it exactly ([Client half](#client-half-lead)).

## The rule (`sim/hitscan.ts`)

`traceLine(map, x0, y0, z0, dx, dy, rise, maxDist): LineHit | null` — the one implementation.

- The line starts at (x0, y0), `z0` above the floor, runs along the unit floor direction (dx, dy) and climbs `rise`
  metres per metre along the floor (0: level), for `maxDist` metres.
- It walks the tiles with the existing DDA (`traceTiles`, corner rule included) through a tile query that calls a tile
  solid when the line's **lowest height inside that tile** (over the span where the line is in it; a corner it only
  touches counts as that point) is below the tile's top by more than 1e-9 m. A line exactly at a top grazes it and
  passes. Off the map (`inBounds` false) always blocks, however high.
- The hit: a **face** (`nz` 0, face normal in nx, ny, z = the line's height there, below the top), or, where a falling
  line entered above the top and came down into the tile, the **top** (`nz` 1, nx = ny = 0, z = the top, t where the
  line reaches it). Level bullets never make a top hit.
- `HeightQuery` = `{ heightAt(tx, ty), inBounds?(tx, ty) }` (GameMap has both; heights are float32, 0.95 m reads
  0.949999988).

Built on it (`sim/los.ts`):

| Helper | Line | Used by |
| --- | --- | --- |
| `clearLine(map, ax, ay, az, bx, by, bz)` | the segment between two heights (no smoke) | HE damage (0.2 m over the grenade → torso 1.0 m), blast pushes, the audio's occlusion; a bang's wall test (`sim/bang.ts`, tiles only: at ≥ 1 m to the ears, so a low wall does not muffle a flashbang's or an HE's bang, a wall halves it) |
| `lineOfSight(map, smokes, ax, ay, bx, by, az = 0, bz = 0)` | `clearLine` + `smokeClear` | flashbangs (flash → eyes), `soldiersSee`; `Visibility.canSee` with the defaults |
| `soldiersSee(map, smokes, ax, ay, bx, by)` | `lineOfSight` at `EYE_HEIGHT` both ends (mutual) | bots (`visibleEnemy`); team sight (`sim/team-sight.ts`: the radar's spotting — one line per enemy pair, so a teammate behind low cover spots, and is spotted, as he shoots) |
| `tilesClear(map, ax, ay, bx, by)` | along the floor (z 0 → 0): every solid blocks | pickups (`drops.ts`), the ui's pickup hint |
| `traceRay(map, targets, x0, y0, angle, range, z = AIM_HEIGHT)` | level at chest height, then the nearest body | bullets and pellets |

The heights that matter: low solids 0.95 m, **bullets 1.2 m** (`AIM_HEIGHT`), **knife 1.1 m** (`KNIFE_HEIGHT`),
**eyes 1.6 m** (`EYE_HEIGHT`), walls 2.2 m, tall blocks 3 m (a test pins low < chest, walls and tall > eyes). So:

- Bullets and pellets fly over crates, sandbags and low walls and hit whoever is behind; walls and tall blocks stop them
  with the same face impact as before (normal, surface, z = 1.2). Whizz-bys follow the longer path (a soldier crouched
  behind a low wall hears the rounds go over). The muzzle is pulled in by a wall in front, not by a low block.
- A bullet that runs out of range over a low block lands on its **top**: `impact` z = the top, normal (0, 0, 1), the
  block's surface (a crate top is wood) — never a floor impact inside a crate.
- The knife swings over low solids (no strike on a crate you face; a wall still takes the strike).
- Bots see eye to eye, so they see and engage across low cover — as their bullets fly — and never through a wall.
- Flashbangs: a flash far behind a low wall blinds eyes that see over it; one at the foot of its far side is shielded
  from eyes a few metres back (the line runs into the wall). HE: a grenade on the floor just behind a low wall is
  shielded from a torso on the other side; one on the wall's top reaches over. (Both were already 3D; now one call.)
- Unchanged: movement (`moveCircle`, bots' shortcuts `walkClear`: every solid), grenade physics, smoke (dense smoke
  still blocks sight; carved holes let it through), hitscan damage ignoring smoke, the audio's echo taps (sound
  reflects off low walls too).

## Tests (sim half)

`tests/sim-heights.test.ts` (25): the height classes; `traceLine` level over low tops and into walls, grazing a top,
a falling line on a top (t, point, z), a climbing line on a face, the corner rule for walls (41 angles, no slipping)
and over two low blocks touching at a corner (blocked below their tops, clear above), off the map at any height, the
floor line equal to the 2D rule (600 random segments); bullets over a crate, sandbags and a low wall into a soldier
and a dummy; walls and tall blocks with their impacts; pellets never striking a low block; pellets running out over a
crate block landing on its top; a whizz over a low wall; the muzzle; the knife; sight eye to eye (mutual), smoke, the
floor default; a bot engaging a player across a low wall (sees on the first tick, fires and hits) and not across a
wall; flashbang and HE over and behind a low wall; a 20 s bot fight across a low wall (identical hashes and logs,
bullets that crossed the wall and hit, deaths); two minutes of 3 v 3 on **Dust Yard**: bullets cross low cover to hit,
no face impact at or above a tile's top, every floor impact at the ground's height, deaths. `sim-los` gained mutual
sight on the test yard. The Dust Yard soak (`integration-dust-yard`) is unchanged and green under the new rule.

Live check (`bun tools/shot.ts heights <outDir>`, real GPU, Dust Yard's grenade yard): across the sandbag line
(x 49–52, y 43) Viper fired 7 shots over it and hit the player 7 times; the player's 3 bullets all flew over it into
Viper (hit markers, damage numbers); no impact on the sandbags. With the sim half alone the same frames showed an
unfair window — with the fog of war on, Viper behind the sandbags was not drawn (only its sound pings) while it shot;
the client half closed it (the scenario now fails unless the player sees Viper there).

Two tests pinned the retired rule and now follow the new one: `sim.test.ts` (the per-step log test turns the bots off:
on the test yard they now see the player over the crates and open fire) and `effects-events.test.ts` (the tracer
test's shot now flies over the low wall into the arcade wall beyond, at chest height, still below the drawn muzzle).

## Client half (lead)

The user's next report, at night (`fog-blocked-by-low-wall-3`): "fog of war vision is blocked by the low wall, while I
can shoot through it, which is not logical" — and worse, bots saw and shot the player over low walls while the
player's screen hid them. Plus, from the first report, "the flashlight's light sometimes gets blocked by that box's
shadow". Everything the player sees now mirrors the sim's helpers (no second rule):

**0. Bodies and effects** (`client/visibility.ts`):

- `canSeeSoldier(x, y)` = `soldiersSee(map, smokes, eye, x, y)` within `EYE_SIGHT_MAX` — the bots' own test, so it is
  mutual: whoever can see (and shoot) the player is drawn. Used for enemy bodies and corpses (`soldiers.ts`), name
  tags and radar blips (`ui/game-ui.ts`), the awnings' see-through (`props.ts`), the pings of shots and steps
  (`ui/ui-events.ts`: the `Listener` gained `canSeeSoldier`; blasts ask `canSee` at their `z`), and what a soldier's
  body shows (a reload's magazine, a flashed soldier's glint, blood on a hit: `effects-core.ts hiddenSoldier`).
- `canSee(x, y, z = 0)` = `lineOfSight(map, smokes, eye, x, y, EYE_HEIGHT, z)`: muzzle flashes and tracers at
  `AIM_HEIGHT` (a hidden enemy's tracer still comes out of the fog where its path is seen at that height), grenades at
  `z + GRENADE.radius`, bounces, blasts and impacts at their `z`, decals and blood pools at the ground there, footprints
  at the ground (`effects-core.ts hidden(team, x, y, z)`). A grenade on a crate top is now seen.

**1. The eye row** (`glsl/occlusion.ts`, CPU `client/sight.ts`, layout `render/occlusion-layout.ts`): row 0 is built
exactly like a light's row with the light at the eye's height (`uEye.z` = `EYE_HEIGHT`): R the hard reach (walls and
tall blocks, cut `SMOKE_SEE_INTO` into dense smoke as before — smoke carving included), G/B/A the low run. The fog
(`glsl/lighting-fog.ts`) reads it as a light's shadow is read (`rowLight`: the two nearest texels' `rowShadow`
verdicts, blended — never the blended texels), with the old crisp reach edge for the eye. So behind a low run the
floor is hidden only in its geometric dead zone, far × 1.6 / (1.6 − h) (2.46 × far for 0.95 m), and seen beyond it;
anything above about 1.2 m behind a low run is seen. What counts as seen: floors at 0; wall faces from the tile in front
at the face point's height (the upper courses of a wall behind a low wall are seen); low tops at their top; roofs
always; entities, props and lit particles at their own height (`applyFogAt`); soldiers and dummies at `EYE_H`
(`bodyOutAt`), so a body drawn by `canSeeSoldier` is never greyed. `LOW_TOP_PASS` and the low-top reach are gone.
CPU: `sightAlong` returns the texel (`Reach`); `rowSees(r, dist, z, pz)` is `rowShadow` without its soft edges;
`rowSeesAt(row, angle, …)` reads an RGBA row as the shader does; `shadowEnd(r, z)`; `canSeePoint(…, z)`; `eyeRow`
returns RGBA texels. Debug: `__scrim.ext.world.eyeSees(rows, x, y, z)` judges the GPU's row (the `fight`, `fb-*` and
`ui-pings` checks use it).

**2. The radar** (`ui/radar.ts`): each of its 120 rays keeps the reach and the unseen stretch [near, shadow end); it
fills the wedges out to the low wall's shadow and again from its end to the reach (a wedge on the shadow's side edge is
lit whole). `lastSight` carries `from` / `to`. The debug overlay strokes the dead zones along the eye's rays.

**3. Light rows** (`marchReach` / `marchRow`, shared with the eye):

- **The flashlight pop** (the user's "sometimes"): the walk skipped the light's own tile. Flush against a crate the
  flashlight sits 0.4 m inside the crate's tile, so that crate threw no shadow, and half a metre back it threw a long
  one. The walk now counts the origin's own tile when it is lower than the light (a low run from 0); a light inside a
  solid at least as tall as itself (a lamp on a wall) still ignores its tile and shines out. Measured on the real GPU
  (`heights-crate`, the floor behind the crate pair in the cone, stepping back 0.15 m at a time): before 150, 145,
  140, 52, 52, 51; after 51, 51, 52, 52, 52, 51 (golden hour; night 37–41).
- **A flashlight pushed into a wall**: flush against a wall (or a wall-height crate stack) the barrel's light sits
  inside it, and a light inside a solid at least as tall as itself skips its tile — so it lit the far side of the
  wall (a crate top behind a crate stack read 131 with the light on, 26 off). `keepLightOut` (rig/draw.ts) now pulls
  such a light back along the line from the soldier's centre to just in front of the wall's face (`traceLine` level
  at the light's height; 26 / 27 after) — the flashlight (`addFlashlight`) and the muzzle flash's light
  (`effects-guns.ts`, drawn at the rig's muzzle while the sim's is pulled in only within 0.52 m). Over a low crate
  it stays put (the crate's tile shadows the floor, above).
- **Joined runs**: a later low run that starts inside the first one's floor shadow (before far · h / (h − height))
  joins it, so a sandbag line behind a crate darkens the floor behind both. One that starts beyond it is still not
  kept (one run per angle).
- The shadow itself is geometry: a flashlight (~1.47 m) over a 0.95 m crate darkens the floor up to 2.8 × the distance
  of the crate's far edge, so flush against a crate about 1 m of floor behind it stays dark, and the cone lights the
  floor beyond. The levers, if it still reads wrong, are the light's height or a softer penumbra, not the rule.
- **Sun shadows never eat a point light**: `shade()` adds point lights after the sun term, independent of
  `sunShadow`; the one place that did not was a soldier's own sun shadow (`entity-soldier-shadow.ts`), which took
  away the sun's share of sun + sky only, so a player's long golden-hour shadow cut a dark stripe through their own
  flashlight's beam whenever they aimed down-sun. It now counts the point lights at that spot (`pointLights`) in the
  share. Measured (`heights-crate`, courtyard sand, two points equally lit by the beam, one in the shadow): light off,
  183 beside / 119 in it; light on, before 210 / 154, after 210 / 188.

### Tests

- `tests/heights-sight.test.ts` (11): `canSeeSoldier` is `soldiersSee` and mutual at 2600+ random pairs over Dust Yard
  with and without smoke (some seen only over low solids); across the night report's low wall the player sees Viper,
  whose feet are fogged and whose eyes are not, and Viper engages the player; walls and dense smoke hide both ways;
  fog off; `canSee(x, y, z)` is `lineOfSight` from the eye at five heights; the floor at the wall's foot hidden, a muzzle
  over it seen, the floor beyond seen; Viper's flash and tracer drawn over the wall, not through the building; pings;
  the eye row's dead zone behind that wall matches `canSee` every 5 cm and chest height is always seen; round every
  low solid on Dust Yard the shader's reading of the RGBA row agrees with `lineOfSight` from the eye but on edges
  (1.1 %, each checked to flip on a neighbouring texel or a 10 cm step); the GPU builds row 0 from `uEye.z`.
- `tests/heights-light.test.ts` (7): a flashlight inside a crate's tile shadows the floor behind it and lights its
  top (and the line rule agrees); stepping back 1 cm at a time moves the shadow's end by at most 1.8 cm, where the
  geometry puts it; joined runs (flashlight, lantern) and the floodlight's unjoined one; a lamp inside a wall; round a
  lone crate the row and `clearLine` agree on floors and tops (lights inside its tile included) but on edges; the
  soldier's shadow counts point lights; a flashlight pushed into a wall is pulled back to its face, one over a crate
  stays.
- Updated: `world-sight` (the eye sees over a low solid: its top, not the floor in its shadow, the floor beyond; the
  texel layout; the shader's reading vs the exact ray at floor and eye height), `integration-dust-yard` (the eye row
  vs `lineOfSight` from eye height, floors and eye height: 0 of 3936 differ), fakes of `Listener` /
  `VisibilityQuery`.
- Scenarios (`tools/scenarios/heights.ts`, real GPU): `heights-wall` (night, flashlights, the player south of the low
  wall at (18–21, 18), Viper 2 m behind it: before, Viper hidden, 10 of his effects hidden, the floor behind the wall
  hidden to the building; after, Viper drawn with his name tag and blip, 0 hidden, the floor hidden only to y 15.4 and
  seen beyond; the GPU eye row equals the CPU's there, 0 of 2048 values, 204 texels over a low run) and
  `heights-crate` (golden and night, the flashlight over the crate pair, stepping back; the player's own shadow along
  the beam; flush against the wall-height crate stack; the numbers above). The `occlusion` scenario: 0/2048 texels differ on every row (eye worst 0.016 m). `fight`: 16/3510 points on
  edges; `fb-carve` / `fb-he-smoke`: 0/5200+ (the carved smoke still agrees); `ui-pings`: the radar's lit area is the
  fog's at 2656/2656 points; the sim's `heights` now fails if the player does not see Viper over the sandbags.

### Files of other tracks edited (surgically)

soldier: `systems/soldiers.ts`, `rig/draw.ts` (`keepLightOut`), `glsl/entity-soldier-common.ts` (`bodyOutAt`), `entity-soldier.ts`,
`entity-dummy.ts`, `entity-soldier-shadow.ts`; world: `client/sight.ts`, `client/visibility.ts`,
`systems/props.ts` (awnings, `eyeSees`), `render/occlusion-layout.ts`, `glsl/occlusion.ts`, `glsl/lighting.ts`,
`glsl/lighting-fog.ts`, `glsl/entity-props.ts`, `tests/world-sight.test.ts`; effects: `systems/effects-core.ts`,
`effects-guns.ts`, `effects-grenades.ts`, `effects-blasts.ts`, `effects-impacts.ts`, `effects-flashed.ts`,
`effects-decals.ts`, `glsl/entity-common.ts`, `glsl/particles.ts`, `tests/effects-decals.test.ts`; ui:
`ui/game-ui.ts`, `ui/ui-events.ts`, `ui/radar.ts`, `ui/debug-overlay.ts`, `systems/hud.ts`,
`tests/ui-events.test.ts`; sim (comments only): `sim/los.ts`, `tests/sim-heights.test.ts`, `docs/tracks/sim.md`;
scenarios: `core.ts`, `feedback-kit.ts`, `ui.ts`, `sim.ts`, `signature.ts`, `perf-kit.ts`.

## Contract changes

Sim half:

- `hitscan.ts`: new `traceLine`, `HeightQuery` (moved here; `los.ts` re-exports it), `LineHit` (`TileHit` + `z`, `nz`);
  `traceRay` takes a `HeightQuery` and an optional height (default `AIM_HEIGHT`); `RayResult.wall` is a `LineHit`.
- `los.ts`: `lineOfSight` gained optional heights `az`, `bz` (default 0: floor to floor, the old behaviour); new
  `soldiersSee`; `clearLine` and `tilesClear` are `traceLine` underneath (`tilesClear` now takes a `HeightQuery`).
- Events unchanged in shape. Behaviour: `impact` at a range end over a low block has z = its top and its surface;
  wall-face impacts carry the line's height (`AIM_HEIGHT` for bullets, as before for walls); `ricochet` only on faces.
  The effects spray such a top impact's dust, sparks, chips and puffs from the top (`floorImpact` spawns at `e.z`;
  fix round, `tests/effects-block-top.test.ts`), not from the floor inside the block.
- `bot-senses.ts` uses `soldiersSee`; `blast.ts` flash uses `lineOfSight` with heights; `melee.ts` and `firing.ts` use
  `traceLine`.

Client half:

- `Visibility` / `VisibilityQuery`: `canSee(x, y, z = 0)` (from `EYE_HEIGHT` to z), new `canSeeSoldier(x, y)`.
  `ui/ui-events.ts` `Listener`: `canSee(x, y, z?)`, new `canSeeSoldier`. `effects-core.ts`: `hidden(team, x, y, z = 0)`,
  new `hiddenSoldier`.
- Occlusion row 0 has the light rows' layout (R hard reach, G/B low run, A its height), from `uEye.z`; `LOW_TOP_PASS`
  removed. `marchReach` / `marchRow` count the origin's own tile when lower than the origin and join a run inside the
  first one's floor shadow.
- `client/sight.ts`: `sightAlong` returns a `Reach` (the `Sight` type is gone); new `rowSees`, `rowSeesAt`,
  `shadowEnd`, `LOW_TOP_SLACK`; `canSeePoint(…, z = 0)`; `sightReach` is the hard reach; `eyeRow` returns RGBA texels.
- GLSL: `rowLight(row, origin, height, pos)` (lighting.ts; `lightShadow` uses it), `rowShadow(…, eye)`; the fog's
  `visibilityAt(p, z)`, `seenAtZ(p, z)`, `applyFogAt(col, p, z)` (`visibilityOf` is gone); `EYE_H`; `bodyOutAt(s, base,
  fogZ, …)` beside `bodyOut`.
- `__scrim.ext.world.eyeSees(rows, x, y, z?)`; the radar's `lastSight` gained `from`, `to`.
- `rig/draw.ts`: new `keepLightOut(map, x, y, light)`; `addFlashlight(out, muzzle, light, map?, x?, y?)` uses it
  with the map and the soldier's centre (a light inside a solid at least as tall as itself is pulled back to its
  face).

## Open issues

- One low run per angle: a low run that starts beyond the first one's floor shadow is not kept by the eye row or a
  light row, so its own shadow is missing there (the fog shows floor `canSee` calls hidden; on Dust Yard 0 of 3936
  random points differ, round every low solid about 1 % on edges). A second run per row would fix it.
- Corpses are seen eye to eye (as soldiers), though a body on the floor right behind a low wall is physically below
  the line; its blood pool follows the floor rule and shows once the eye sees that floor.
- Props (palms, barrels, the well) still block no line: bullets and sight pass through them, as before; their
  shadows in light rows are unchanged (casters).
- Covered roofs (2.2 m) are not solids for lines (as before): nothing a line starts from is that high under a roof.
- There is no vertical aim: bullets are level, so they never strike a low block's top except at their range's end.
- A flashlight over a crate still leaves about 1 m of floor behind it dark (geometry at 1.47 m); if playtests find it
  odd, raise the light a little or soften its low-run penumbra.

## Fix round: thin posts

Palm trunks and the floodlight's pole used to let bullets and sight through (hitscan and `lineOfSight` walked tiles
only), while grenades bounced off them. They now follow the line rule as thin posts: `PROP_INFO.stem` (palm 0.17 m,
floodlight 0.09 m: what their shaders draw at chest and eye height, and their sun casters' radii) builds
`GameMap.stems`; `traceLine` meets them after the tile walk (`LinePost`; `LineHit.post` names the post, and impacts
take its surface: wood, metal), so bullets, the knife, sight, HE damage, flashbangs and blast pushes stop at them.
`tilesClear` (reach) and the audio's occlusion pass `TILES_ONLY`. The client mirrors it: `sightAlong` cuts at the
grid's stems (the radar, `canSeePoint`), and the eye's occlusion row at the frame's casters at least as tall as the
eye standing on open floor (`stemCasters` / `stemCut`, `glsl/occlusion.ts`), which are the stems by construction
(`tests/sim-stems.test.ts`; the world `occlusion` scenario compares GPU and CPU beside the courtyard palm). A range
sign's board (1.13 m) and the low props stay under the rule's lines: bullets fly over them.
