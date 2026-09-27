# Soldier track — the rig, the soldier and weapon looks, readability (M2)

PLAN §5 "The soldier: how the body moves", §7 M2, §8 moment 5 and §10 ("SDF soldiers are hard to read at small
size"). What the track built, the hooks it filled, the contract changes the lead should fold into
[ARCHITECTURE.md](../ARCHITECTURE.md), the tuning knobs, and what is left.

## What you see

**The body moves** (CPU rig, `client/rig/`, computed every frame from the interpolated sim position, the aim and the
sim's events; the shader draws the parts between the joints it returns):

- **Planted feet.** Each boot stays where it landed; the next foot in turn lifts once it is as far behind its rest
  spot as a foot lands ahead of it, and swings to a spot a little over half a step ahead along the movement,
  aiming where that spot will be when it lands. One rule serves running, strafing and backpedalling. Starting off,
  the first foot goes at once (a quick 0.14 s swing) and the second after half a step; a shuffle under way becomes
  the first step. The longest step is the sim's footstep distance (`MOVE.stride`, 0.78 m in the world), so boots land
  with the footstep sounds. A foot left far off its spot (a sharp turn) steps at once; standing, feet that ended up
  off their rest spots shuffle home one at a time, into a bladed stance with a rifle.
- **Twist and sway.** Hips turn toward the movement (toward the aim when backpedalling, with hysteresis round the
  90° line), shoulders toward the aim (a rifleman blades his stance), and the spine twists between them within
  1.15 rad (a fast turn drags the hips along). The pelvis sways over the standing foot, bobs with the stride and
  sinks at a run; the head bobs ±1.5 %; the torso leans into acceleration on a spring.
- **Arms.** Two-bone IK from each shoulder to that weapon's grips (`holds.ts`): rifle grip and foregrip (the
  Scattergun's forend, which rides the pump), pistol two-handed, knife one-handed, a grenade in the right hand. The
  gun converges on the aim point (within ±0.3 rad), so the barrel points where the bullets go.
- **Recoil** kicks the gun back along the aim and up, rolls the shoulders; the hands ride the gun.
- **Keyframed actions** (`actions.ts`, `reloads.ts`), keyed on the sim's own stage events and timings so they stay
  in step at any frame rate and in slow motion: magazine reloads (off hand to the well, mag out, to the vest pouch,
  new mag in, seated, charging handle or slide; the Longshot's bolt by the firing hand), the Scattergun's shell by
  shell (one cycle per `shell` event) and its pump, the pump after every Scattergun shot and the bolt after every
  Longshot shot, weapon switches (lower, swap, raise over the sim's draw time), the knife's slash (right to left)
  and stab (wound up, straight out), grenades (pin pulled with the off hand, the arm cocked overhand or dropped for
  a lob, the swing and follow-through, the next grenade fetched from the belt).
- **Hits** flinch the torso and head on springs and twist the shoulders away from the blow. **Death**: the knees
  go, the body tips over along the killing shot and lands with a small bounce, arms flopping loose; the weapon is
  the sim's `DroppedWeapon` (drawn tumbling and lying); bodies stay 30 s after their soldier respawns (10 at most).
- **Training dummies** wobble when hit, topple along the blow and swing back up on `dummyReset`.

**The look** (`render/glsl/entity-soldier*.ts`, `entity-weapon.ts`, `entity-dummy.ts`): analytic parts met by the
camera ray (tapered tubes, ellipsoids, spheres, flat weapon parts at a height), so a body has true height, leans away
from the screen centre with the walls, is lit by `LIGHTING` (sun and its shadows, sky, lamps, flashlights) with
height-field normals, and writes its depth. Two teams:

- **Desert raiders** (team 0): dark earth-brown tunic and trousers with full sleeves, a leather chest rig with a
  brass bandolier, a crimson shemagh wound round the head with its tail down the neck, a crimson scarf over the
  shoulders and down the back, a satchel.
- **Task force** (team 1): near-black fatigues and plate carrier with mag pouches, a cobalt helmet with a
  night-vision mount, cobalt shoulder patches and a cobalt ID panel on the assault pack.
- Five weapons and three grenades in hand and on the floor (red-dot carbine with a weapon light, wooden-pump
  Scattergun, scoped Longshot with a bolt, the Sidearm's slide, a clip-point knife).
- A **sun shadow** cast from up to 8 capsules along the sun (exact 2D capsules in a frame squashed by the sun's
  elevation, penumbra widening with height; it takes away only the sun's share of the floor's light, so it vanishes
  in wall shadow and under roofs) and a **contact shadow**.
- **Flashlights** (`F`): a shadowed warm cone from the weapon's light along the barrel.

**Readability at play zoom** (PLAN §10 — the biggest open issue at the start of this pass: in golden light a raider
was a small, low-contrast reddish shape the colour of the sand). `tools/scenarios/soldier.ts` `soldier-read` shoots
both teams on sun-baked sand, paving, in a wall's shadow and under the arcade roof at noon, golden hour and night, at
15 tiles, plus the following camera. What changed:

1. **Value.** Both kits are dark (a raider in khaki and bare forearms was camouflaged on sand; slate turned beige
   in the low golden sun, which hits vertical cloth 2.5× harder than the floor). Cloth is matte (a golden
   specular sheen washed the task force out).
2. **Team colour where the camera looks**: head, shoulders and back, in hues far from the sand's orange (a
   blue-leaning crimson, a cobalt). It gives off a little light of its own (reflective ID cloth: 2.5 % of its
   albedo by day, 15 % at night), so it holds in shade and moonlight.
3. **Size.** Soldiers and their weapons are drawn **1.18× across the floor and 1.06× in height**
   (`rig/space.ts` `DRAW_SCALE`), broader in the shoulders, hips and limbs, with a bigger head: the footprint the
   camera sees grows ~50 % without the soldier towering over 2.2 m walls or 1.8 m lanterns. The sim's circle stays
   0.3 m.
4. **Silhouette edge.** A thin dark edge (≈1.5 px, 60 %) round every body, weapon and dummy, laid under the body.
   It fades in only when a pixel covers more than ~7 mm of floor, so close-ups keep a clean, un-inked look.
5. **Rim light** that hugs the true silhouette: a faint sheen by day, a moonlit edge tinted by the team at night.
6. **A thin team ring on the ground** (radius 0.52 m, ≈1.7 px, 60 %), painted and lit like the floor so it holds its
   hue on bright sand, with a little glow at night; it fades out in close-ups. The local player's is a little
   stronger and shows at every zoom.

Side by side (before → after, same scenario): at noon the soldiers went from small brown specks to dark
silhouettes with crimson or cobalt heads; at golden hour the player is found at a glance on the sand and the enemy
in the shade by its cobalt head and ring; at night both teams read by their team colour, ring and rim where before
the player was a dark red smudge.

## Modules

| File | What |
| --- | --- |
| `client/rig/rig.ts` | `SoldierRig`: events in (`onShot`, `onReload`, `onSwitch`, `onMelee`, `onPin`, `onThrow`, `onHit`, `onDeath`, `onSpawn`), `update(RigInput) → RigPose` (body space) |
| `client/rig/gait.ts` | Planted feet: `createGait`, `stepGait`, `snapGait`, `restSpot`, `gaitPhase`; `GAIT` |
| `client/rig/torso.ts` | Hip target, spine limit (`TWIST`), damped springs (sub-stepped, stable at any frame rate) |
| `client/rig/ik.ts`, `vec.ts` | Two-bone IK with a pole; small immutable 3D vectors |
| `client/rig/body.ts` | `BODY` proportions, `RigPose`, `WeaponPose`, `MAG_STATE`, `restPose` |
| `client/rig/holds.ts` | `WEAPON_GEOMETRY` (grip-frame points the weapon shader draws: butt, muzzle, bore, support, port, magazine well, handle, travel, kick), `HOLDS` per `HoldStyle`, `weaponPoint` |
| `client/rig/actions.ts`, `reloads.ts`, `keys.ts` | The action layer (switch, reload, pump / bolt after a shot, knife, pin / cock, throw) and its keyframe helpers |
| `client/rig/death.ts`, `dummy.ts` | The fall along the killing blow; the dummy's wobble, fall and rise |
| `client/rig/space.ts` | `DRAW_SCALE`, `toBody`, `worldPoint`, `worldDir` (below) |
| `client/rig/pack.ts` | `packPose` (the uExtra layout), `packShadow` (capsules), `QuadCover` / `coverPose` (the quad a body covers), `WEAPON_KIND` |
| `client/rig/draw.ts` | `drawSoldier`, `drawShadow`, `drawDummy`, `drawDrop`, `addFlashlight`, `RING`, `ORDER`, `FLASHLIGHT`, `BodyBuffers` |
| `client/rig/anchors.ts` | `muzzleAnchor`, `ejectAnchor`, `magAnchor` (below), the live-pose table |
| `client/systems/soldiers.ts` | The system: one rig per soldier fed by the sim's events, fog of war, corpses, dummies, drops, flashlights; `__echo.ext.soldier` (`stats()`, `pose(id?)`, `corpses()`) |
| `render/glsl/entity-soldier-common.ts` | `SOLDIER_PRELUDE`: the ray, body space (`setupBody`), analytic parts (`tube`, `ellipsoid`, `sphere`), `lay()` layering, the silhouette edge, `bodyOut()`, `darkness()` |
| `render/glsl/entity-soldier.ts`, `-parts.ts` | The soldier: palettes, boots, vest, pack, headgear, limbs, the weapon in hand, rim |
| `render/glsl/entity-soldier-shadow.ts` | Sun shadow, contact shadow, the ground ring |
| `render/glsl/entity-weapon.ts` | `WEAPON_GLSL` (every weapon and grenade, in hand and held items) and `WEAPON_FS` (dropped weapons) |
| `render/glsl/entity-dummy.ts` | The training dummy |
| `tools/scenarios/soldier.ts`, `soldier-kit.ts` | Scenarios (below) and their helpers |

## Contracts

- **Body space** (`client/rig/space.ts`). The rig works where a soldier has its true proportions and the world is
  shrunk by `DRAW_SCALE` (xy 1.18, z 1.06) **about the world's origin**, not about the soldier, so a boot planted in
  body space stays planted in the world however far the body moves. The system feeds the rig `toBody(x)`; a
  `RigPose` (and `__echo.ext.soldier.pose()`, and `livePose()`) is in body space. The soldier and weapon shaders map
  the camera ray into body space (`setupBody()`: `rO.xy /= s.xy`, `rD.xy *= s.z / s.xy`; heights are body heights,
  `rD.z` stays 1) and take the lit surface back (normals by the inverse scale, depth at `h · s.z`). The CPU maps to
  the world only what the world sees: shadow capsules, the body's quad, the anchors, the flashlight. Dummies are
  life size.
- **Anchors** (`client/rig/anchors.ts`), used by the effects track: `muzzleAnchor`, `ejectAnchor`, `magAnchor`
  `(soldier, weapon?, aim?, pose?, out?) → { x, y, z, dirX, dirY, dirZ }` in the **world**: the drawn gun's muzzle
  (the flash and every tracer start here), its ejection port (brass out to the right, up and back), its magazine
  well (a spent magazine falls from here). With the live pose (default) they follow the drawn gun through recoil,
  reloads and switches; without one, the weapon at its ready hold along the aim, within 3 cm of the drawn gun
  standing still (tested). `out` makes them allocation-free. Carbine muzzle ≈ 0.95 m out at ≈ 1.45 m.
- **uExtra** (soldier, `pack.ts`): 16 vec4 — pelvis + hip yaw, chest + shoulder roll, head + head yaw, chest
  forward + bob, knee L + foot yaw L, knee R + foot yaw R, ankles, shoulders, elbows, hands, weapon grip + yaw,
  (kind, pitch, action travel, `MAG_STATE`). Weapon kinds (`WEAPON_KIND`): 1 carbine, 2 scattergun, 3 longshot,
  4 sidearm, 5 knife, 6 HE, 7 flash, 8 smoke.
- **Entity parameters**: soldier `uP[0]` base x, y (world), team, local; `uP[1]` time, alpha, seed, fallen;
  `uP[2]` rim, weapon light. Shadow `uP[0]` base x, y, contact radius, ring (`RING`: 0 none, 1 team, 2 local);
  `uP[1]` capsule count, alpha, team; uExtra: up to 8 capsules (A.xyz, r, B.xyz, 0; world). Dropped weapon
  `uP[0]` x, y, z (lowest point), yaw; `uP[1]` kind. Dummy `uP[0]` x, y, facing, alpha; `uP[1]` tilt direction,
  tilt, time, seed.
- **Depth** (`EntityDraw.depth`, new): soldiers, dummies and dropped weapons write their depth, so brass, a dropped
  magazine or blood droplets on the floor below them are hidden under them (particles are drawn after entities;
  before this they were painted over any soldier standing above them). Their shaders discard empty pixels and
  write the floor's depth on their faint fringe and edge. Props and grenades do not set it.
- **Fog of war**: an enemy the local eye cannot see (`ctx.visibility.canSee`) fades out (14/s) with its shadow; its
  body too; never the local player or a teammate. A flashlight's light is kept (it spills, like explosion light).

## Contract changes (for ARCHITECTURE.md)

- `render/frame.ts` (appended): `EntityDraw.depth?: boolean`.
- `render/renderer.ts` (**two lines**, lead's file): `drawEntities` sets `gl.depthMask(!additive && e.depth)` per
  entity and restores `false` after.
- `client/frame-builder.ts` (**one line**, lead's file): `EntityList.add` resets `depth` (draws are pooled).
- The soldier track now draws the soldiers larger than life (`DRAW_SCALE`); `RigPose` is in body space.
- `client/rig/anchors.ts`: `magAnchor` added; every anchor takes an optional `out`.
- ARCHITECTURE's module map row for `client/systems/`: the soldier system is `soldiers` (the placeholder is gone).

## Shared edits outside the track's own files

- `src/render/renderer.ts`, `src/client/frame-builder.ts`, `src/render/frame.ts` — the depth flag above (4 lines).
- `tests/soldier-*.test.ts` are the track's own; no other track's tests were touched.

## Tuning knobs

`DRAW_SCALE` (`space.ts`); `BODY` (`body.ts`); `GAIT` — `lead`, `startSwing`, `overlap`, `catchUp`, `settle*`,
`swingShare` (`gait.ts`); `TWIST` (`torso.ts`); `KICK_IMPULSE`, `HAND_RATE` and the spring constants in `update()`
(`rig.ts`); `HOLDS`, `WEAPON_GEOMETRY` (`holds.ts`); `LOWERED`, `LOWER_SHARE` and the knife / throw keys
(`actions.ts`); reload keys, `PUMP_AT`, `BOLT_AT` (`reloads.ts`); `FALL_TIME` (`death.ts`); `RIM`, `RIM_LOCAL`,
`SEEN_RATE`, `CORPSE_TIME`, `MAX_CORPSES` (`systems/soldiers.ts`); `FLASHLIGHT` (`draw.ts`); in GLSL: the palettes
and `TEAM_EMI` (`entity-soldier-parts.ts`), `EDGE_COL`, `EDGE_ALPHA`, `edgeStrength()` (`entity-soldier-common.ts`),
`RING_RADIUS`, `RING_ALPHA`, `RING_ALPHA_LOCAL` and the contact shadow (`entity-soldier-shadow.ts`), the rim
(`entity-soldier.ts`).

## Scenarios and tests

Scenarios (`bun tools/shot.ts <name> <dir>`; bots' AI off; `SHOT_W=640 SHOT_H=400` is plenty for the close-ups):

| Scenario | What |
| --- | --- |
| `soldier-read` | Readability: three of each team on sand, paving, in a wall's shadow and under the arcade roof at play zoom, noon / golden / night, then the following camera |
| `soldier-teams` | Both teams side by side, play zoom and near, noon / golden / night |
| `soldier-look` | Both teams with every weapon, close up and at play zoom |
| `soldier-walk` | Run, strafe, backpedal, walk and a fast turn at 0.25×, frame by frame (§7 M2 "done when") |
| `soldier-fire` | A carbine burst (recoil, flash at the drawn muzzle, brass from the port) and a Scattergun shot and pump |
| `soldier-reload` | Carbine, Scattergun (shells, pump), Longshot (bolt), Sidearm (slide) |
| `soldier-switch` | Carbine → sidearm → carbine: lower, swap, raise |
| `soldier-throw` | Pin, cock, throw, the next grenade; the knife's slash and stab |
| `soldier-hit` | Flinch; the killing shot and the fall along it; a dummy wobbles, falls and stands up |
| `soldier-night` | The tunnel at night with three flashlights |

Tests: `soldier-rig` (IK: lengths, pole, reach; feet: standing still, alternation, one swing at a time walking,
running keeps up, **starting off without a split or a dip**, strafe and backpedal, shuffling home after a stop and a
turn, determinism; hips and spine limit), `soldier-pose` (limb lengths through a run, strafe, backpedal and turn;
hands on the rifle's grips; determinism; recoil; death along the blow; reload and switch keys; anchors: fallback,
the drawn muzzle through body space, the ready hold matching the drawn muzzle, the magazine well).

## Performance

The rig and its draw calls cost ~8.5 µs per soldier per frame (Bun, 8 soldiers). The draw path (shadow capsules,
quads, parameters, lights, anchors) allocates nothing per body per frame. The rig itself still computes with small
immutable vectors: ~150 short-lived objects per soldier per frame (most scalar-replaced by the JIT; the pose's 27
joints escape). If a profile on the target machine shows GC pauses, the next step is a reused pose plus out-param
vector helpers in `rig.ts`, `ik.ts` and `gait.ts` (the corpse list keeps a rig's last pose by reference, so a reused
pose must be copied there).

## Notes for other tracks

- **effects**: `magAnchor(soldier, weapon)` gives the drawn magazine well (≈1.4 m up); the dropped magazine in
  `effects-guns.ts` `onReload` still starts at 0.34 m out, 0.95 m up. Tracers start at the drawn muzzle (≈1.45 m),
  while the sim's impacts are at `AIM_HEIGHT` 1.2 m: near the screen edge a tracer's end can sit ~0.1 m off the
  spark by parallax.
- **ui**: the name tags sit right over the soldiers' heads, which carry the team colour; placing them a little
  above (toward the top of the screen, or offset away from the view centre like the lean) would keep both.
- **lead**: fold in the depth flag and `DRAW_SCALE`; if soldiers should read even bigger, the camera's
  `viewHeight` (15) is the other lever.

## Open issues

- The flinch is modest at play zoom (the head moves ~0.15 m); it reads in slow motion.
- Reaching for the vest pouch in a reload, the off-hand elbow swings well out to the side (plausible, a little wide).
- The rig's vectors allocate (above).
- The raiders' shemagh pattern reads as a swirl close up.
