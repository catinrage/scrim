# Crouch round — lower, slower, silent, steadier; bullets chest to chest

The user's decision (ROADMAP "Decisions", with one change: the key): hold **C** to crouch — not Ctrl, since Ctrl+W
closes the browser tab and a page cannot stop it — or toggle it (Settings › Controls › Toggle crouch); a gamepad
crouches on R3. Crouched a soldier is slower (about a third of its run speed, never running), silent and steadier;
bullets travel chest to chest, so a crouched soldier behind a low wall is covered: he peeks over it and sees (and is
seen), but must stand up to shoot over it. Between standing soldiers nothing changed: the golden master
(`tests/golden/`) is byte-identical.

## The stance (`sim/stance.ts`)

- `BUTTON.Crouch` (appended, `1 << 11`) is a held button; the client turns a toggle into a held one
  (`client/controls.ts`). `Soldier.crouch` (appended) runs 0 (standing) → 1 (crouched) and back over
  `CROUCH.time` = 0.18 s, linearly, a tick at a time (`stepStance`, first thing in a living soldier's tick, before it
  moves). The button going down or up emits `stance` (appended event: soldier, `crouch`, where). A respawn stands the
  soldier up (`resetStance` in `placeAtSpawn`).
- Everything follows the amount, so a soldier half way down is half way in between, and at 0 every number is exactly
  the standing one (a drop of 0 subtracted, a factor of 1 multiplied: the golden master proves it):

| | Standing | Crouched | Where |
| --- | --- | --- | --- |
| Eye (sight, the fog of war) | 1.6 m | 1.1 m | `eyeHeight`, `soldiersSee`, flashbangs, `Visibility.eyeZ` |
| Chest (rounds leave it and are aimed at it) | 1.2 m | 0.8 m | `chestHeight`, `Wielder.muzzleZ`, `traceShot` |
| Top of the body | 1.8 m | 1.2 m | `bodyTop` (for later: vehicles, drones) |
| The blade | 1.1 m | 0.7 m | `swing` (the knife's action height less the drop) |
| The throwing hand | 1.2 m | 0.8 m | `throwHeight`, `Thrower.z` (the arc the client draws is the throw) |
| Top speed | the item's run (walk ½) | 0.34 × run, walking or not | `stanceSpeed` in `moveSoldier` |
| Metres per footstep | 0.78 | 0.55 | `strideOf` |
| Spread (base and bloom) | × 1 | × 0.6 | `steadiness`, `Wielder.steady`, `coneOf(…, steady)`, `spreadCone` |

- **Silent**: crouched a soldier is never faster than `MOVE.quietSpeed` (2.6 m/s), so its steps are never loud —
  the audio plays none, bots hear none — by the same rule as walking; nothing special-cases the stance, so spamming C
  buys no silent running (a soldier fast enough to be heard is heard: `sim-stance`).
- **Steadier**: the moving penalty never applies crouched (1.6 m/s is below 55 % of any run speed); a crouched,
  still, scoped Longshot is perfect on every shot, unscoped it is 0.6 of its standing spread.
- HE is unchanged: the blast still reaches the torso at 1.0 m, crouched or not, so a grenade on the low wall a soldier
  crouches behind still hurts him.

## Chest to chest (`sim/shot-line.ts`)

`traceShot(map, targets, x0, y0, z0, angle, range)` is one round: the vertical aim every soldier takes without a
thought, deterministic, in the sim (the client sends no vertical aim). The round leaves the shooter's chest (`z0`,
the wielder's `muzzleZ`); when a body is the first thing along the aim in plan (`Target.crouch`, appended, tells a
crouched soldier from a standing one or a dummy), its line ends at that body's chest where it enters it, under the one
line rule (`traceLine` with a rise); otherwise it flies level at the shooter's chest. When both ends are at the same
height — standing to standing, standing to a dummy — it is `traceRay` itself: the old code path, to the bit (and 400
random shots over Dust Yard agree, `sim-crouch-lines`). What follows:

- A crouched soldier (chest 0.8 m) just behind a low wall (0.95 m) is covered: a standing enemy's round comes down
  into the wall's face (or its top, where it comes down inside it). Far enough behind it — about 3/8 of the way to the
  shooter — he is exposed again, as the geometry says (from 9 m, 5 m behind the wall).
- His own round rises from 0.8 m into the same wall; he stands up to shoot over it (the muzzle is pulled in by a low
  block in front of a crouched chest, too).
- He still sees over it: eyes 1.1 m over 0.95 m, eye to eye and mutual (`soldiersSee` takes each soldier's eye
  height), so bots see and engage him, the fog of war draws him, and he sees them.
- A round the spread carries past him flies level over the wall — a miss, not a strike on the wall.
- On open ground a crouched body is hit like a standing one, at its chest; two crouched soldiers across a low wall
  shoot level into it.
- `bullet.z1` (appended): where the line ended (a body's chest, where a solid met it; `z` at its range), so a tracer
  ends at the right height. `hit.z` is the chest (the blade's strike height for the knife).
- `reaches(map, x0, y0, z0, x, y, r, z)`: would a round from there reach that chest, solids alone — the bots' fire
  discipline.

## Bots (`sim/bot-stance.ts`)

- **Fire discipline, always**: a bot holds its fire while its round would only strike a low wall (its target crouched
  behind one, or it crouched behind one). Between standing soldiers a seen soldier's chest is always in reach (the
  map's heights are 0.95, 2.2 and 3 m and the stems are taller than any line), so nothing a bot did changes: the
  golden master's 90 s fight is identical with it on.
- **Crouching**, with `SimRules.botsCrouch` (appended; on by default; the golden rules pin it off, as when the logs
  were recorded): to reload behind low cover (a low solid between it, crouched, and the enemy standing up) and while
  it waits between bursts there — down and still, so a strafe does not carry it out; it stands up to fire over it and
  fires once its chest clears the wall. Fighting beyond `BOT_STANCE.far` (11 m, within its gun's range: a bot's screen
  reaches 13–18 m to the side) with a clear crouched line, it crouches and holds still, bursts and pauses alike, for
  steadier shots. It stands to move and to close in, and whenever its target is covered (no ducking then: it strafes
  and waits for him to show, so two bots crouched behind low walls never wait each other out). A choice holds
  `BOT_STANCE.hold` (0.35 s) unless it must stand to fire or duck to reload (`BotBrain.stanceTimer`, appended). No
  random draws: a sim with the rule off runs exactly as before.
- Crouched bots move slowly and silently, as anyone does.
- Soaks (5 simulated minutes of 3 v 3, seed as the soak test's): the test yard, crouched 30 % of the time alive,
  213 deaths (212 without); Dust Yard 12 %, 115 (105). The soak tests (the test yard and the maze, Dust Yard, Dust
  Valley) pass with bots crouching.

## Client

- **The eye**: the Interpolator carries a soldier's crouch as its pose `z`; `Visibility.eyeZ` is the local soldier's
  stance's eye height (`eyeAt` of the interpolated crouch) and `canSee` asks the sim's `lineOfSight` from it. The fog
  system gives the GPU that height (`uEye.z`), so the eye row is a light's row from 1.1 m crouched: behind a low wall
  the floor is hidden up to far × eye / (eye − h) — 7.3 × far crouched, 2.46 × far standing — and anything standing
  behind it is still seen. The row's thin posts are the sim's stems whatever the stance (`STEM_H`: casters at least as
  tall as a standing eye). The CPU reference takes the height: `sightAlong`, `sightReach`, `canSeePoint`, `eyeRow`
  (`eyeZ` last, default `EYE_HEIGHT`), `occlusionRows(…, eye.z)`; the radar (`RadarFrame.eyeZ`), the debug overlay
  (`eye.z`) and the world's `cpuRows` / `eyeSees` (`worldStats.eyeZ`) use it.
- **Soldiers are seen eye to eye at their stance**: `canSeeSoldier(x, y, eyeZ?)` takes the target's eye height
  (bodies, tags, radar blips, awnings, pings through `Listener.canSeeSoldier`, `effects-core.hiddenSoldier`); the
  soldier shader judges a body's fog at its eyes (`uP[2].w` = its crouch, `CROUCH_EYE_DROP`), so a body drawn is never
  greyed.
- **Effects**: a muzzle flash and its tracer are fogged at the round's own height (`shot.z`, the line between `z` and
  `z1`); a tracer ends at `z1`; the grenade arc leaves the crouched hand (`throwArc(…, { z: throwHeight(s, …) })`).
- **The pose** (`client/rig/crouch.ts`, `RigInput.crouch`, eased in and out): still, a rifleman's kneel — the pelvis
  down to 0.53 m, the front boot out ahead with its knee up over it, the rear knee on the ground with its shin back
  along the floor and the boot on its toes (`RigPose.toes` → `uExtra[7].w`, the boot's pitch), the torso hunched and
  leaning in over the gun, the head low and forward, the gun and hands down with the chest; crouch-walking, a
  shallower squat (pelvis 0.64 m) with 0.72-length steps (`GaitInput.stride`). The legs' IK does the bending; limbs
  keep their lengths. The shader shades a crouched body's AO as standing (`gCrouch`).
- **Reading it at play zoom**: from straight above a lower head is only ~3 % smaller, so the cues are the shape (the
  shin trailing behind a kneel, the head forward), the shorter sun shadow and — the one added cue — the ground ring,
  which tightens round a crouched soldier (0.52 → 0.42 m, `RING_CROUCHED`: a low profile at a glance).
- **HUD**: a stance figure beside armour (standing dim bone, crouched lit amber, cross-faded by `--crouch`) with its
  `C` key; the key reminder lists `C crouch`; the pause menu's controls table lists it. `HudModel.crouch`.
- **Settings**: `settings.crouch` ("hold" | "toggle", appended, remembered with the preferences), Settings ›
  Controls › Toggle crouch (under Display: the screen keeps its height and its keyboard focus order). A change of
  mode, or a death, stands a toggled crouch up (`CommandSampler.standUp`); a menu keeps it.
- **Audio**: crouched steps are silent (never loud); `stance` plays `rustle` — a band of cloth noise swept down going
  down (with a knee pad meeting the ground) or up standing up, soft (−26 dB peak, about a footstep; heard within 9 m).

## Tests

| File | Covers |
| --- | --- |
| `sim-stance` (10) | Down in `CROUCH.time` and up as fast; `stance` on each change, none while held; a tap dips a little; a respawn stands up; heights exact standing, 1.1 / 0.8 / 1.2 crouched; steadiness and stride; crouched speed walking or not; slowing mid-run and running again; short silent steps; crouch-spam buys no silent running |
| `sim-crouch-lines` (17) | The low-wall duel on the lanes: covered crouched (into the near face, below the top), hit standing; sight both ways; crouched rounds rise into the wall, standing ones fly over; crouched v crouched; exposed far enough behind; open ground both ways; every Scattergun pellet on the crate; the muzzle pulled in crouched; `traceShot` = `traceRay` between standing bodies (400 random shots); the first body decides; steadiness and a crouched scoped Longshot perfect; the knife low in the open, into a crate crouched; the crouched throw and `throwArc` tick for tick; a flash beyond a low wall blinds a standing soldier, not a crouched one |
| `sim-bot-stance` (8) | Fire discipline with the rule on and off; crouched to reload behind a low wall, standing to fire over it, rounds all clearing it; standing in the open; crouched and still to shoot far (rounds from the crouched chest); never with the rule off; crouched steps quiet; a fight across low walls deterministic |
| `crouch-client` (16) | The eye's height; `canSee` / `canSeeSoldier` = the sim's lines from 1.1 m (mutual); the dead zone; a crouched eye's row as the shader reads it = the line rule round every low solid on Dust Yard but on edges; the GPU's row from `uEye.z`, stems at `STEM_H`; C not Ctrl, R3; hold and toggle; the sampler drives the sim; the HUD model; the remembered mode; the kneel and the crouch-walk (limbs whole, knees, pelvis), smooth down and up, deterministic; the Interpolator's crouch |
| `audio-cues` | `stance` → `rustle` |
| golden master | Unchanged, byte for byte (the golden rules pin `botsCrouch` off) |

Scenarios (`tools/scenarios/crouch.ts`, Dust Yard, real GPU):

- `crouch-poses`: every skin standing beside itself crouched, both teams, play zoom at noon, golden hour and night,
  and close up. The tight ring and the trailing shin tell the crouched from the standing at a glance.
- `crouch-duel`: the low wall at (18–20, 18). The player crouched just behind it sees Viper (eye to eye); Viper's
  rounds strike the wall (a run: 7 shots, 4 on the wall, the rest misses flying over, 0 hits); the crouched player's
  rounds leave at 0.8 m and strike its near face (5 of 5); standing he hits Viper over it (4 of 5), and is hit back;
  the HUD's figure lit while crouched.
- `crouch-walk`: down, a crouch-walk east then north-east and back up, at game-time steps of 1/64–0.07 s, close up.
- `crouch-fog`: night, flashlight on: the floor north of the wall standing `0000011111` (seen beyond the dead zone),
  crouched `0000000000` (hidden to the next wall); the GPU's eye row equals the CPU's at both heights (0 of 2048
  values). Crouched, the lower flashlight lights the wall, not the floor behind it.
- `crouch-settings`: Settings › Controls › Toggle crouch, and the controls follow it.

## Contract changes

Sim (appended only): `BUTTON.Crouch`; `Soldier.crouch`; `BotBrain.stanceTimer`; `SimRules.botsCrouch`; events
`stance`, `bullet.z1`; `Target.crouch`; `Wielder.steady` (and `muzzleZ` is the stance's chest); `Thrower.z`,
`launchAt(…, z)`, `throwSpeed(…, z)`, `flatReach(…, z)`; `soldiersSee(…, aEye, bEye)`; `coneOf(…, steady)`. New
modules `sim/stance.ts`, `sim/shot-line.ts`, `sim/bot-stance.ts`. The golden rules (`tests/golden/plan.ts`) gained
`botsCrouch: false`.

Client: `core/input.ts` action `crouch` (KeyC, pad 11); `CommandSampler.crouchToggle`, `crouched`, `standUp()`;
`settings.crouch` + `CROUCH_MODES` (prefs); `Visibility.eyeZ` follows the stance, `canSeeSoldier(x, y, eyeZ?)`,
`Listener.canSeeSoldier(x, y, eyeZ?)`, `effects-core.hiddenSoldier(…, eyeZ?)`; `client/sight.ts` functions take the
eye height; `occlusion.ts` `STEM_H`; `RadarFrame.eyeZ`; the debug overlay's `eye.z`; `worldStats.eyeZ`; the
Interpolator's soldier `z` is its crouch; `RigInput.crouch`, `RigPose.toes`, `GaitInput.stride`, `uExtra[7].w` (the
rear boot's pitch), `SoldierLook.crouch` → `uP[2].w`, the shadow's `uP[1].w` (the ring); `drawShadow(…, crouch)`;
`HudModel.crouch`; the cue `rustle`.

### Files of other tracks edited (surgically)

sim: `sim.ts` (one call), `soldiers.ts` (speed, stride, reset), `spread.ts`, `hitscan.ts` (`Target`), `los.ts`,
`bot-senses.ts`, `bots.ts` (one hook), `blast.ts` (the flash's eyes), `grenade-throw.ts`, `items/hitscan.ts`,
`items/melee.ts`, `items/throw.ts`, `items/targets.ts`, `items/wielder.ts`; world: `client/visibility.ts`,
`client/sight.ts`, `systems/fog.ts`, `systems/props.ts`, `systems/world-debug.ts`, `glsl/occlusion.ts`; soldier:
`rig/rig.ts`, `rig/gait.ts`, `rig/body.ts`, `rig/pack.ts`, `rig/draw.ts`, `systems/soldiers.ts`,
`glsl/entity-soldier.ts`, `-parts.ts`, `-shadow.ts`; effects: `effects.ts`, `effects-core.ts`, `-guns.ts`,
`-grenades.ts`, `-impacts.ts`, `-flashed.ts`; ui: `hud-view.ts`, `css/hud.css`, `format.ts`, `menus.ts`, `prefs.ts`,
`radar.ts`, `debug-overlay.ts`, `game-ui.ts`, `ui-events.ts`, `systems/hud.ts`, `core/input.ts`; audio: `cues.ts`,
`recipes.ts`, `synth-world.ts`, `catalog.ts`; lead: `client/game.ts` (the mode, `standUp`, the eye's crouch),
`client/interpolate.ts`, `client/controls.ts`, `tools/scenarios/index.ts`; tests: `tests/golden/plan.ts`,
`sim-items-trigger` (the wielder literal), `audio-cues` (the sample).

## Open issues

- (Closed, defect A25.) To a grenade a body is as tall as its stance (`bodyTop`: 1.8 m standing, 1.2 m crouched): a
  throw arcing over a head passes, a crouched soldier is flown over where a standing one is hit. What comes down on a
  body bounces on its top and then drops or rolls off — nothing rests on a head (`Post.yields`,
  sim/projectiles/posts.ts; tests/sim-body-tops.test.ts).
- There are no headshots or body zones: a round aims at the chest; a crouched body's band (0–1.2 m) only matters for
  what later aims above it (drones, `Command.aimZ` in P3c). When P3c's `aimZ` lands, the chest-to-chest aim should
  stay its default.
- P6b's `ACTORS` should take the stance's numbers (`CROUCH` in `sim/stance.ts`: the drops, speed, stride, spread).
- The kneel is the pose's clearest cue from above; the front knee hides under the support arm. A soldier kneels on
  its right knee whatever it holds (the rifle's bladed stance decides which foot is forward).
- A bot crouches still beyond 11 m only; bots do not yet seek low cover to crouch behind (they use what they happen
  to fight from), nor flank a covered target.
