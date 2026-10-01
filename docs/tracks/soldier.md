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
  the sim's `DroppedWeapon` (drawn tumbling and lying); bodies stay 30 s after their soldier respawns (10 at most),
  each on the rig it fell on — its fall plays on to the ground however soon the soldier is back, on a new rig.
  The fall keeps to the body's own floor, short of walls, crates and props (below, "The fallen").
- **Training dummies** wobble when hit, topple along the blow and swing back up on `dummyReset`.

**The look** (`render/glsl/entity-soldier*.ts`, `entity-weapon.ts`, `entity-dummy.ts`): analytic parts met by the
camera ray (tapered tubes, ellipsoids, spheres, flat weapon parts at a height), so a body has true height, leans away
from the screen centre with the walls, is lit by `LIGHTING` (sun and its shadows, sky, lamps, flashlights) with
height-field normals, and writes its depth. Two teams, four skins each (below, "Team skins"); the classic looks:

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

## Team skins (skins round)

The user asked for "different sets of skin for each team like in real Counter-Strike". Each team has four faction
skins; a skin is a parameter set of the one soldier shader (the soldiers are SDF shaders), not a new shader:

| Team | Skin | Uniform and camo | Headgear (from above) | Over the torso | Pack |
| --- | --- | --- | --- | --- | --- |
| Raiders | **Desert Raiders** (classic) | earth-brown tunic and trousers | crimson shemagh, its tail down the back | leather chest rig, brass bandolier, crimson scarf over the shoulders | satchel |
| Raiders | **Street Crew** | black hoodie, black jeans (denim), white trainers, bare hands | crimson hood over a black balaclava, its back lying on the shoulders | hoodie: crimson raglan shoulders and a stripe down the back, kangaroo pocket, drawstrings | none |
| Raiders | **Guerrilla** | tiger-stripe jungle camo, rolled sleeves | crimson headwrap knotted at the back, two tails flying | canvas chest rig of four pouches, X harness on the back, crimson neckerchief ends on the shoulders | small pack with a blanket rolled across its top |
| Raiders | **Mercenary** | dark shirt and trousers, tan gloves and boots | crimson cap, its bill out over the brow, shades under it | coyote plate carrier (a tan slab round the neck from above), webbing rows, a crimson badge on the back plate | none |
| Task force | **Task Force** (classic) | near-black fatigues, knee pads | cobalt helmet with a night-vision mount and side rails | plate carrier, mag pouches | assault pack with a cobalt ID panel |
| Task force | **Urban SWAT** | all black, balaclava, knee pads | a bigger cobalt riot helmet, its smoked shield raised across the brow (a black band from above) | heavy vest: high collar, big pouches, a cobalt ID panel across the whole back; big cobalt shoulder armour | none |
| Task force | **Arctic** | white and grey snow camo, grey mittens, snow boots | cobalt parka hood framing the face in a cream fur ruff | puffy parka under a light rig | big white ruck with a roll on top |
| Task force | **Recon** | woodland camo, face paint | boonie: a wide camo brim bound in cobalt round a cobalt crown | light rig | olive ruck with a bedroll |

Every skin keeps its team's identity where the camera looks — crimson or cobalt on the head and both shoulders (plus
the team ring and the silhouette edge, drawn for everyone) — so the sides read at a glance at play zoom at noon,
golden hour and night (`skins-mix`). The skins differ within a team by shape from above (the headgear, the pack,
the torso's size, shoulder armour), not only by colour; the kits stay dark or cool, never sand-coloured (a raider in
khaki vanished on sand), the arctic whites aside, which read as cool grey against the warm sand.

- **The sim carries the skin** (`sim/skins.ts`, `Soldier.skin`, appended): which of its team's skins a soldier
  wears (0 the classic look), in the state, so snapshots, hashes and a future server carry it. A bot is dealt one of
  the skins its team wears least (`botSkin`: four bots on a team wear all four), by a hash of the sim's seed and its
  id — deterministic, and it draws nothing from the gameplay RNG, so adding a bot changes nothing that happens
  afterwards. A player wears `SoldierInit.skin`; `Sim.setSkin(id, skin)` is a new sandbox action (it emits nothing);
  skins survive respawns and restarts (`reset` carries them in the roster).
- **The player picks theirs** for each team in Settings › Kit (`ui/kit-picker.ts`): a card per skin with its
  top-down figure drawn in its own colours (`ui/kit-figure.ts`: the same headgear, torso, pack and shoulders as the
  shader, on a sand-lit disc), its name, four swatches and its description on hover; ← / → and the d-pad move along
  a row. `settings.skinRaiders` / `skinTaskForce` (appended; ids), remembered with the preferences (`CHOICE_PREFS`);
  `Game` adds the player in its pick and `applySettings` dresses it (`pickedSkin`), so a pick shows at once.
- **One table** (`client/rig/skins.ts`: the kits `RAIDERS`, `TASK_FORCE`): names, notes, part styles (`HEAD`,
  `TORSO`, `PACK`, `CAMO`), colours in linear light, the torso's size. Since foundation P6a a team's look
  (`client/looks/team-looks.ts` `TEAM_LOOKS`: its colour, ring paint, sleeve shade and the kits it wears) says who
  wears which; the shader's tables are generated from the looks' kits in order (`render/glsl/entity-soldier-skins.ts`:
  a palette row per kit), and the menu's figures and swatches read them.
- **The shader** (`entity-soldier.ts`, `-parts.ts`, `-heads.ts`, `-skins.ts`): the draw passes the body's palette row
  in `uP[0].z` (its team look's first row + its skin, `paletteRow`: raiders 0–3, task force 4–7); `palette()` reads the
  row's team colour and sleeve shade (`SK_TEAM`, `SK_SLEEVE`) and picks the look (`SKIN_K` = the row; before P6a:
  team × 4 + skin), and the styles branch on it — uniform per draw,
  so a body takes one path. Two things keep the program lean: the palette is read from the tables where it is used
  (copied into globals, the colours stayed live in registers through the whole shader and cost every pixel ~5 %),
  and the limbs are drawn in loops the compiler keeps rolled, with one two-layer camo pattern (`camo()`, shaped per
  kind by `CAMO_SHAPE`), so the pattern's code is in the program a few times, not eight. One program for every skin:
  a new soldier program costs this driver ~0.5 s to build and ~4.7 s at its first draw, and every entity look is
  now built twice (the weather-free copies), so a program per skin would add a minute of loading.
- **Performance** (GPU timer queries in detailed mode, `skins-perf` with `SKINS_LAB`: six soldiers at 1080p, the
  pre-skin shader built from the parent commit and swapped in, rounds interleaved in one session, medians; the GPU
  was shared with other agents' runs, so single rounds swing ±15 %):

  | Soldier draws (6 soldiers) | before skins | with skins | |
  | --- | --- | --- | --- |
  | close up (5 tiles), mixed skins | 0.372 ms | 0.457 ms | +23 % |
  | play zoom (15 tiles), mixed skins | 0.158 ms | 0.207 ms | +31 % |
  | close up, everyone in the classic looks (quiet GPU) | 0.339 ms | 0.402 ms | +19 % |

  At play zoom that is ~0.05 ms a frame for six soldiers (~3 % of a 1.6 ms GPU frame; ~0.13 ms for 8 v 8). Where
  it goes (ablations): ~10 % is the new variants' code (headgear, torsos, packs, camo) even when a body takes the
  classic path, ~7 % the plumbing (the table lookups, the torso's size as a uniform). Tried and dropped: the palette
  copied into globals (5 % more), eight inlined camo copies (12 % more), a program per skin (compile-time
  specialised: ~8 % over the old shader, but each program costs ~0.5 s to build and ~4.7 s at its first draw on this
  driver, twice with the weather-free copies), and an early exit discarding the quad's empty margins (pixel-exact,
  but no faster: a warp with one body pixel runs the whole shader anyway).

## The fallen: on their own floor, seen where they lie (fix round)

- **A body stays on its floor** (`client/rig/fall-room.ts`). The rig laid a body ~1.7 m along the killing blow (its
  head's centre, drawn `DRAW_SCALE` across), so one shot with its back to a wall fell into it and vanished under the
  wall's top. `layFall(map, x, y, blow)` walks discs of the body's half width (0.3 m, its shoulders) along the blow
  and turns up to 60° either side: the full fall where there is room; else, weighing a turn (1 m per rad) against a
  shorter slide, turned along the wall (it slides along it) or lying flat with a shorter slide, its feet sliding
  out; with no room to lie flat anywhere it crumples along the blow — the seat drops and pulls back, the back and
  head rest against the wall, the legs slide out in front, never further than the floor behind it (`fallLayout`,
  `FallLay.room / back`). Arms flop out only as far as the floor beside them (`side`); against a wall they tuck in,
  the elbow bent up. Walls, crates, the map's edge and props (`GameMap.obstacles`) all count. The blood pool
  gathers where the body now lies (`bleedAlong(room)`, `effects-pools.ts`).
- **The fallen are seen where they lie** (`client/rig/fallen.ts` `lyingPoint`). A kept corpse was judged for the fog
  of war at its standing point turned about its pelvis by a blast's shove, which could sit behind a palm trunk while
  the body lay in plain view (and a body not yet a corpse at the spot it stood on). A fallen body is now judged at
  the first of its pelvis, chest and head the local eye sees (eye to eye, as soldiers are), and drawn with its base
  there (`SoldierLook.lie`), so its fog, its roof and its contact shadow are judged where it lies too.

## Modules

| File | What |
| --- | --- |
| `client/rig/rig.ts` | `SoldierRig`: events in (`onShot`, `onReload`, `onSwitch`, `onMelee`, `onPin`, `onThrow`, `onHit`, `onDeath`, `onSpawn`), `update(RigInput) → RigPose` (body space) |
| `client/rig/gait.ts` | Planted feet: `createGait`, `stepGait`, `snapGait`, `restSpot`, `gaitPhase`; `GAIT` |
| `client/rig/torso.ts` | Hip target, spine limit (`TWIST`), damped springs (sub-stepped, stable at any frame rate) |
| `client/rig/ik.ts`, `vec.ts` | Two-bone IK with a pole; small immutable 3D vectors |
| `client/rig/body.ts` | `BODY` proportions, `RigPose`, `WeaponPose`, `MAG_STATE`, `restPose` |
| `client/rig/holds.ts` | `WEAPON_GEOMETRY` (grip-frame points the weapon shader draws: butt, muzzle, bore, support, port, magazine well, handle, travel, kick — since P7a today's models' anchors, client/looks/anchors-legacy.ts; an item's are its look's model's), `HOLDS` per hold style (the item look's, moved by its `holdOffset`), `weaponPoint` |
| `client/rig/actions.ts`, `reloads.ts`, `keys.ts` | The action layer (switch, reload, pump / bolt after a shot, knife, pin / cock, throw) and its keyframe helpers |
| `client/rig/death.ts`, `dummy.ts` | The fall along the killing blow, short of walls (`FallLay`, `fallLayout`, `bleedAlong`); the dummy's wobble, fall and rise |
| `client/rig/fall-room.ts` | `layFall`, `roomAlong`: how a body goes down on its own floor (the room along the blow, turns along a wall, the room behind and beside it); `FALL_ROOM` |
| `client/rig/fallen.ts` | Where each fallen body lies, published for the effects (`publishFallen`, `fallenAt`); `lyingPoint`, where the fog of war judges a fallen body |
| `client/rig/skins.ts` | The kits: `RAIDERS`, `TASK_FORCE`, the N-team proofs' `MILITIA` (the raiders' kits in emerald), `HEAD` / `TORSO` / `PACK` / `CAMO`, the team colours `RAIDERS_COLOR` / `TASK_FORCE_COLOR` / `MILITIA_COLOR` (which team wears which, and the lookups — `skinOf`, `skinIndex`, `pickedSkin` —, are `client/looks/team-looks.ts`'s, foundation P6a) |
| `client/rig/space.ts` | `DRAW_SCALE`, `toBody`, `worldPoint`, `worldDir` (below) |
| `client/rig/pack.ts` | `packPose` (the uExtra layout), `packShadow` (capsules), `QuadCover` / `coverPose` (the quad a body covers), `WEAPON_KIND` |
| `client/rig/draw.ts` | `drawSoldier`, `drawShadow`, `drawDummy`, `drawDrop`, `addFlashlight`, `RING`, `ORDER`, `FLASHLIGHT`, `BodyBuffers` |
| `client/rig/anchors.ts` | `muzzleAnchor`, `ejectAnchor`, `magAnchor` (below), the live-pose table |
| `client/systems/soldiers.ts` | The system: one rig per soldier fed by the sim's events, falls laid out (`layFall`), fog of war (the fallen where they lie), corpses (with their skins), dummies, drops, flashlights; `__scrim.ext.soldier` (`stats()`, `pose(id?)`, `shown(id?)`, `corpses()`, `fallen(id)`) |
| `render/glsl/entity-soldier-common.ts` | `SOLDIER_PRELUDE`: the ray, body space (`setupBody`), analytic parts (`tube`, `ellipsoid`, `sphere`), `lay()` layering, the silhouette edge, `bodyOut()`, `darkness()` |
| `render/glsl/entity-soldier.ts`, `-parts.ts`, `-heads.ts` | The soldier: boots, limbs (rolled loops), what is worn over the torso, the pack, the headgear per skin, the weapon in hand, rim |
| `render/glsl/entity-soldier-skins.ts` | `SKIN_GLSL`: the palette generated from the team looks' kits (a row per kit, with its team's colour and sleeve shade: `SK_TEAM`, `SK_SLEEVE`, `PALETTE_ROWS`), `palette(row, night)` (`SKIN_K`; the palette read where used), `camo()` / `CAMO_SHAPE` |
| `render/glsl/entity-soldier-shadow.ts` | Sun shadow, contact shadow, the ground ring |
| `render/glsl/entity-weapon.ts` | `WEAPON_GLSL` (every weapon and grenade, in hand and held items) and `WEAPON_FS` (dropped weapons) |
| `render/glsl/entity-dummy.ts` | The training dummy |
| `tools/scenarios/soldier.ts`, `soldier-kit.ts`, `skins.ts`, `soldier-fall.ts` | Scenarios (below) and their helpers |
| `sim/skins.ts` | `DEFAULT_SKIN`, `validSkin(skin, count)`, `botSkin(…, count)` (the sim's half of the skins; a team's count is its definition's `skins`, foundation P6a) |
| `ui/kit-picker.ts`, `ui/kit-figure.ts`, `ui/css/kit.css` | Settings › Kit: the picker, a skin's top-down figure and swatches |

## Contracts

- **Body space** (`client/rig/space.ts`). The rig works where a soldier has its true proportions and the world is
  shrunk by `DRAW_SCALE` (xy 1.18, z 1.06) **about the world's origin**, not about the soldier, so a boot planted in
  body space stays planted in the world however far the body moves. The system feeds the rig `toBody(x)`; a
  `RigPose` (and `__scrim.ext.soldier.pose()`, and `livePose()`) is in body space. The soldier and weapon shaders map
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
- **Entity parameters**: soldier `uP[0]` base x, y (world: where it stands, or where it lies fallen), palette row,
  local; `uP[1]` time, alpha, seed, fallen; `uP[2]` rim, weapon light, (free: was the skin), crouch. Shadow `uP[0]` base
  x, y, contact radius, ring (`RING`: 0 none, 1 team, 2 local); `uP[1]` capsule count, alpha, (free: was the team),
  crouch; `uP[2]` the ring's paint (its team look's `ring`); uExtra: up to 8 capsules (A.xyz, r, B.xyz, 0; world). Dropped weapon
  `uP[0]` x, y, z (lowest point), yaw; `uP[1]` kind. Dummy `uP[0]` x, y, facing, alpha; `uP[1]` tilt direction,
  tilt, time, seed.
- **Depth** (`EntityDraw.depth`, new): soldiers, dummies and dropped weapons write their depth, so brass, a dropped
  magazine or blood droplets on the floor below them are hidden under them (particles are drawn after entities;
  before this they were painted over any soldier standing above them). Their shaders discard empty pixels and
  write the floor's depth on their faint fringe and edge. Props and grenades do not set it.
- **Fog of war**: an enemy the local eye cannot see (`ctx.visibility.canSeeSoldier`) fades out (14/s) with its
  shadow; its body too, judged where it lies (`lyingPoint`); never the local player or a friend (a teammate or an
  ally: the sim's relations, `sim/teams/teams.ts`). A body is judged at once the first time it is shown and as it
  respawns (no fade): one added or respawned out of sight starts hidden. A flashlight's
  light is kept (it spills, like explosion light).
- **Skins**: `Soldier.skin` (sim), `SoldierLook.row` (`paletteRow`) → `uP[0].z`, `SoldierLook.ring` → the shadow's
  `uP[2]`; the kits are `client/rig/skins.ts`, a team's list its look's `skins` (append a kit to a team's list,
  never reorder: the index is the sim's; a new team is a look appended to `TEAM_LOOKS`: four more palette rows). `rig.onDeath(at, angle, lay?)`: a `FallLay` from
  `layFall` (direction, room along, behind and beside); without one, the full fall along `angle`.

## Contract changes (for ARCHITECTURE.md)

- `render/frame.ts` (appended): `EntityDraw.depth?: boolean`.
- `render/renderer.ts` (**two lines**, lead's file): `drawEntities` sets `gl.depthMask(!additive && e.depth)` per
  entity and restores `false` after.
- `client/frame-builder.ts` (**one line**, lead's file): `EntityList.add` resets `depth` (draws are pooled).
- The soldier track now draws the soldiers larger than life (`DRAW_SCALE`); `RigPose` is in body space.
- `client/rig/anchors.ts`: `magAnchor` added; every anchor takes an optional `out`.
- ARCHITECTURE's module map row for `client/systems/`: the soldier system is `soldiers` (the placeholder is gone).
- Skins round: `Soldier.skin`, `SoldierInit.skin`, `Sim.setSkin` (sim); `settings.skinRaiders` / `skinTaskForce`
  and their `CHOICE_PREFS` (ui); `Game` dresses the player (lead's file, three lines); the settings screen mounts
  the Kit (`ui/menus.ts`, four lines); `styles.css` imports `ui/css/kit.css`.
- Fix round: the blood pool follows the body's lay (`effects-pools.ts`, the effects track's file: `layFall` and
  `bleedAlong` instead of the blow and `FALLEN`).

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
(`entity-soldier.ts`). Skins: `SKINS` (every colour, part and size, `client/rig/skins.ts`), `CAMO_SHAPE`
(`entity-soldier-skins.ts`), the headgear sizes (`entity-soldier-heads.ts`), `EXPOSURE` (the menu's swatches,
`ui/kit-figure.ts`). Falls: `FALL_ROOM` (`fall-room.ts`), `SLUMP_TIP`, `ROOM_MARGIN`, `FOOT_AHEAD`, `FLOP_OUT`,
`ARM_MARGIN` (`death.ts`).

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
| `skins-look` | All eight skins side by side on open sand, play zoom and each team's row close up, noon / golden / night |
| `skins-mix` | A 4 v 4, the bots dealt their skins, over the courtyard at play zoom, noon / golden / night, then the following camera |
| `skins-perf` | GPU cost of six soldiers (1080p, close and play zoom); `SKINS_AB=1` mixed vs classic skins; `SKINS_LAB` A/B of shader variants (patches or a whole source) in one session |
| `soldier-wall-fall` | Shot with its back to the L wall, on its far face, and along it: crumpled, crumpled, turned along it (0.25×) |
| `soldier-palm-body` | Fog of war on: a body killed behind the palm's trunk falls into view and is drawn, then kept as a corpse |

Tests: `soldier-rig` (IK: lengths, pole, reach; feet: standing still, alternation, one swing at a time walking,
running keeps up, **starting off without a split or a dip**, strafe and backpedal, shuffling home after a stop and a
turn, determinism; hips and spine limit), `soldier-pose` (limb lengths through a run, strafe, backpedal and turn;
hands on the rifle's grips; determinism; recoil; death along the blow; reload and switch keys; anchors: fallback,
the drawn muzzle through body space, the ready hold matching the drawn muzzle, the magazine well), `skins-sim` (the
skin's range, dealing: every skin before repeats, deterministic, no gameplay RNG drawn; a player's pick, `setSkin`
and the hash, respawns and restarts), `skins-look` (the table, distinct headgear and kits, the shader's tables are
the table), `skins-kit` (the pick by id, the figures and swatches, remembered and sanitised, the game dressing the
player through a restart, the panel's bots dealt theirs), `soldier-fall` (room along a way, the lay in the open, by a
wall and square against one, the layout never past the room, bodies against walls at any distance and angle, in a
corner, across a one-tile corridor and by a barrel never inside a solid, limbs whole; in the game: the test yard's
wall and its pool, a body behind a palm trunk drawn and kept where it lies, `lyingPoint`).

## Performance

The skins' GPU cost is above ("Team skins"). The rig and its draw calls cost ~8.5 µs per soldier per frame (Bun, 8
soldiers). The draw path (shadow capsules,
quads, parameters, lights, anchors) allocates nothing per body per frame, and since the playtest round (2026-09-29)
neither does a living rig: it writes one live pose in place (`body.ts` `LivePose`) with kept scratch — the out-param
vector helpers (`vec.ts` `…To`), `solveTwoBoneTo`, the gait's scratch, the action layer written into the rig's own
`ActionPose`, the legs and the arms split out (`rig-legs.ts`, `rig-arms.ts`) — bit for bit the poses it computed
before (3,800 frames of every gait, action, the flash and the fall compared). ~1.4 µs a rig update against ~2.9 before
(16 rigs, Bun), and the heap no longer grows between collections. What still allocates while it plays: an action's keyed
layer (a reload, a switch, a swing, a throw, a pump or bolt), a flashed body's layer and a fall's frames (a fallen body
keeps the pose it came to rest in). A pose read from a living rig is live: copy it (`clonePose`) to keep it past the
next update — a corpse, a death's first pose and the tests' pose lists do.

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
- The raiders' shemagh pattern reads as a swirl close up.
- Skins: within a team the four read apart close up and by silhouette; at play zoom (~30 px) it is the headgear, the
  pack and the arctic whites that tell them apart. Faces (balaclava, shades, paint) show only close up. Bots keep the
  skin they were dealt for their life in the sandbox; a round system might re-deal them.
- The fall's room is measured along the spine; a flung hand can still graze a wall beside the body where the walk to
  the side misses a corner, and a body shoved by a blast slides as a 0.4 m circle (`corpse-push.ts`), so its head
  can end over a low crate's edge.
