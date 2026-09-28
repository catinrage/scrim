# Heights round — one 2.5D line rule (sim half)

The user's report, with two screenshots of a low solid (0.95 m) beside a crate:

> there are some elevated blocks where the player can't pass, but it can see through it, throw stuff through it and
> even the flashlight goes through — but shooting through it does not work, and I think it's a bug.
> Also the flashlight's light sometimes gets blocked by that box's shadow.

Before: movement was blocked (right), grenades flew over (right, real 2.5D physics), the fog of war partly saw over low
tops, lamps and flashlights lit over them, but hitscan bullets and the bots' line of sight treated every solid height
as a full wall (PLAN §3 "Scale": "all blocking movement, bullets and sight in the sandbox").

**The lead's decision: one rule for every line.** A line — a bullet, a blade, a line of sight, a blast, light — is
blocked by a solid tile only where the line's height at that tile is below the tile's top. Movement and grenade flight
are unchanged. This part is the sim; the client half (fog of war, radar, light rows) comes next, from the notes below.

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
| `clearLine(map, ax, ay, az, bx, by, bz)` | the segment between two heights (no smoke) | HE damage (0.2 m over the grenade → torso 1.0 m), blast pushes, the audio's occlusion |
| `lineOfSight(map, smokes, ax, ay, bx, by, az = 0, bz = 0)` | `clearLine` + `smokeClear` | flashbangs (flash → eyes), `soldiersSee`; `Visibility.canSee` with the defaults |
| `soldiersSee(map, smokes, ax, ay, bx, by)` | `lineOfSight` at `EYE_HEIGHT` both ends (mutual) | bots (`visibleEnemy`) |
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

## Tests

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
Viper (hit markers, damage numbers); no impact on the sandbags. The same frames show the window below: with the fog
of war on, Viper behind the sandbags is not drawn (only its sound pings), while it shoots.

Two tests pinned the retired rule and now follow the new one: `sim.test.ts` (the per-step log test turns the bots off:
on the test yard they now see the player over the crates and open fire) and `effects-events.test.ts` (the tracer
test's shot now flies over the low wall into the arcade wall beyond, at chest height, still below the drawn muzzle).

## For the client half (fog of war, radar, light rows)

**Until it lands, the player's view is unfair:** a bot behind a low wall sees the player eye to eye and shoots, while
`Visibility.canSee(x, y)` still asks floor to floor (every solid blocks) and the soldiers system hides that bot's body.
Do this first.

Mirror exactly these calls — do not re-derive the rule:

1. **Bodies** (soldiers.ts `ctx.visibility.canSee(s.x, s.y)` for enemies and corpses, the radar blips and name tags in
   `ui/game-ui.ts`, the awnings' see-through test in `systems/props.ts`, the sound pings' "unseen" test in
   `ui/ui-events.ts`): `soldiersSee(map, smokes, eyeX, eyeY, s.x, s.y)` within `EYE_SIGHT_MAX` — the bots' own test,
   so what you see and what sees you agree.
2. **Everything else** asks at its own height: `lineOfSight(map, smokes, eyeX, eyeY, x, y, EYE_HEIGHT, z)` —
   grenades at `g.z + GRENADE.radius`, drops and decals at `map.groundAt(x, y)` (a grenade on a crate top is then
   seen: today's open issue), muzzle flashes and tracers at `AIM_HEIGHT`, impacts at `e.z`. A suggested shape:
   `canSee(x, y, z = 0)` plus `canSeeSoldier(x, y)`.
3. **The eye row** (GPU `glsl/occlusion.ts`, CPU `client/sight.ts`, texel layout `render/occlusion-layout.ts`): a floor
   point at distance d behind a low run [near, far] of top h is hidden while the line from the eye (1.6 m) to the floor
   passes below h at the run's far edge, i.e. up to d = far × 1.6 / (1.6 − h) (2.46 × far for 0.95 m), and seen again
   beyond (until the next run or a wall); anything at or above ~1.2 m behind a low run is seen. That is exactly a light
   row's low-run shadow with the light at `EYE_HEIGHT`: build row 0 like a light row (hard reach = first solid at least
   `EYE_HEIGHT` tall, cut by smoke at `SMOKE_SEE_INTO` as now; G/B/A = the first low run) and judge the fog with the
   lights' `rowShadow(o, dist, EYE_HEIGHT, pz)`. Then point `integration-dust-yard`'s eye-row test at
   `lineOfSight(map, clouds, ex, ey, x, y, EYE_HEIGHT, 0)`. One run per angle is an approximation (a second low run
   behind the first is ignored); the CPU `sightAlong` can walk them all if a test wants the exact rule.
4. **Light rows** already approximate `clearLine(light at hl → point at pz)`: hard stop at solids at least as tall as
   the light, and the first lower run's shadow (`rowShadow` checks the ray's height at the run's far edge). Three
   differences, one of them likely the user's "sometimes":
   - `marchReach` (CPU) and the GPU walk skip the light's own tile (`if (i > 0)`). A flashlight sits 0.25 m behind the
     muzzle, about 0.7 m ahead of the body's centre (`rig/draw.ts`), so a soldier flush against a crate (centre 0.3 m
     from its face) has the light 0.4 m inside the crate's tile: that crate throws no shadow at all, and stepping back
     about half a metre brings a long one back. The shadow pops in and out as the player moves. The rule includes the
     start tile (`clearLine` does: the part of the start tile the line crosses below its top blocks).
   - Only the first low run shadows; a sandbag line behind a crate throws none.
   - Geometry, not a bug: a light at ~1.47 m (the flashlight) over a 0.95 m block shadows the floor up to 2.8 × the
     distance of the block's far edge, so about 2 m of floor right behind a crate stays dark when you shine over it
     from a metre back. If that still reads wrong once the pop is fixed, the levers are the light's height or a softer
     penumbra, not a different rule.
5. Comments that still state the retired rule, all in client-owned files: `client/visibility.ts` (header: "every solid
   blocks"), `client/sight.ts` (header: "the eye: every solid, PLAN §3 — all solids block sight"),
   `render/occlusion-layout.ts` ("The eye's row (PLAN §3: every solid blocks sight)"), `render/glsl/occlusion.ts`.
6. **Effects**: `effects-impacts.ts floorImpact` spawns its particles at z 0.02; a bullet that runs out over a low
   block now reports `impact` z = the block's top with nz 1 (the decal already uses `groundAt`). Level bullets no longer
   mark low walls' faces (`wallImpact`'s "a low wall's hits are just under its top" path now only serves a falling line).

## Contract changes

- `hitscan.ts`: new `traceLine`, `HeightQuery` (moved here; `los.ts` re-exports it), `LineHit` (`TileHit` + `z`, `nz`);
  `traceRay` takes a `HeightQuery` and an optional height (default `AIM_HEIGHT`); `RayResult.wall` is a `LineHit`.
- `los.ts`: `lineOfSight` gained optional heights `az`, `bz` (default 0: floor to floor, the old behaviour); new
  `soldiersSee`; `clearLine` and `tilesClear` are `traceLine` underneath (`tilesClear` now takes a `HeightQuery`).
- Events unchanged in shape. Behaviour: `impact` at a range end over a low block has z = its top and its surface;
  wall-face impacts carry the line's height (`AIM_HEIGHT` for bullets, as before for walls); `ricochet` only on faces.
- `bot-senses.ts` uses `soldiersSee`; `blast.ts` flash uses `lineOfSight` with heights; `melee.ts` and `firing.ts` use
  `traceLine`.

## Open issues

- The client half above (fog of war, radar, name tags, pings, light rows) — the unfair window until it lands.
- Props (palms, barrels, the well) still block no line: bullets and sight pass through them, as before.
- Covered roofs (2.2 m) are not solids for lines (as before): nothing a line starts from is that high under a roof.
- There is no vertical aim: bullets are level, so they never strike a low block's top except at their range's end.
