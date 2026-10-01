# PLAN status (after M6)

> **Historical.** Written when the project was called Echo Strike (now **Scrim**), and not kept up to date since; some
> files it names have since been renamed or removed.

Every bullet of [PLAN.md](../PLAN.md) §1 "In scope", §3 "The look" and §4 "Gameplay in the sandbox", with its state
and where to see it: **done**, **partial** (built, with a gap named) or **missing**. Evidence is a source file, a
`bun test` suite (`tests/…`) or a shot-harness scenario (`bun tools/shot.ts <name> <dir>`; the §8 moments are the
`sig-*` scenarios, which save stills and, with `SHOT_VIDEO=1`, a real-time clip). The summary of what is left is at the
end.

## §1 In scope

| Bullet | State | Evidence |
| --- | --- | --- |
| One map, "Dust Yard": sunlit courtyard, covered arcade, dark tunnel, firing range, grenade yard | done | `src/maps/dust-yard.ts`; `walls`, `overview`, `sig-shade`, `sig-night`; `tests/world-map.test.ts`, `tests/integration-dust-yard.test.ts` |
| Movement, aiming at the mouse, walking quietly, collisions | done | `sim/soldiers.ts`, `sim/collision.ts`; `tests/sim-movement.test.ts`, `tests/collision.test.ts`; `live` (WASD, Shift walks, the soldier faces the cursor); walking steps are silent (`step.loud`, audio and pings) |
| Guns: rifle, pistol, shotgun, sniper, knife; firing, spread and recoil, reloads, switching | done | `sim/weapons-data.ts`, `firing.ts`, `spread.ts`, `reload.ts`, `switching.ts`, `melee.ts`; `tests/sim-weapons.test.ts`, `sim-accuracy`, `sim-gunplay-determinism`; `fx-guns`, `soldier-reload`, `soldier-switch`, `soldier-throw` |
| Grenades that arc, bounce off walls and floors, roll to a stop: HE, flashbang, smoke | done | `sim/grenade-physics.ts`, `grenades.ts`, `blast.ts`; `tests/sim-grenade-physics.test.ts`, `sim-grenades`, `sim-grenade-bodies`; `sig-bank`, `fx-he`, `fx-flash`, `fx-smoke` |
| A procedurally animated soldier: stepping feet, twisting hips and shoulders, arms per weapon, recoil, reloads, deaths | done | `client/rig/**`, `render/glsl/entity-soldier*.ts`; `tests/soldier-rig.test.ts`, `soldier-pose`; `sig-body`, `soldier-walk`, `soldier-fire`, `soldier-hit` |
| Light: sun and sky, time of day, soft wall shadows, shadowed lights (lamps, muzzle flashes, explosions, flashlights) | done | `render/glsl/lighting*.ts`, `client/sky.ts`; `overview`, `occlusion`, `sig-night`, `m6-prop-shadows` (props shadow lights since M6) |
| Line of sight: walls hide what the player cannot see (fog of war) | done | `sim/los.ts`, `client/visibility.ts`, `glsl/lighting-fog.ts`; `tests/sim-los.test.ts`, `world-sight`, `integration-dust-yard` (GPU row = sim); `fight` (GPU vs sim with smoke) |
| Effects: tracers, muzzle flashes, casings, impacts, blood and scorch marks that stay, smoke, explosions, shockwaves, dust | done | `client/systems/effects*.ts`; `tests/effects-*.test.ts`; `sig-burst`, `sig-bank`, `fx-*` |
| Sound: synthesized gunshots, echoes off nearby walls, footsteps, reloads, bounces, explosions | done | `src/audio/**` ([tracks/audio.md](tracks/audio.md)); `tests/audio-*.test.ts`; `audio` scenario, `tools/render-sounds.ts` |
| Training dummies and simple bots that patrol, see you, shoot back and die | done | `sim/dummies.ts`, `bots.ts`, `bot-senses.ts`, `bot-nav.ts`; `tests/sim-bots.test.ts`, `sim-bot-soak`, `integration-bots`; `fight`, `sig-night` firefight |
| Sandbox panel: time of day, fog of war, god mode, infinite ammo, spawn bots, slow motion, debug overlays | done | `ui/sandbox-panel.ts`, `ui/debug-overlay.ts`; `ui-panel` (every control checked through the page), `ui-debug` |

## §3 The look

### Camera

| Bullet | State | Evidence |
| --- | --- | --- |
| Straight down, perspective: walls show their sides, tall buildings lean away from the centre | done | `client/camera.ts`, `glsl/common.ts` `projectWorld`; `walls` |
| ~15 tiles tall (27 wide at 16:9), camera ~20.4 high; both tunable in the sandbox | done | `BASE_VIEW_HEIGHT`, `CAMERA_HEIGHT`; `settings.viewHeight` / `cameraHeight` in the Settings menu (Esc → Settings), pushed by `applySettings`; `tests/camera.test.ts` |
| Leans toward the cursor (~30 %, capped ~5 tiles) | done | `LOOK_AHEAD`, `LOOK_AHEAD_MAX`; `basic` |
| A sniper scope pushes the view far along the aim line | done (M6) | `effects-post.ts` `SCOPE_PUSH` 7 / 12 tiles per scope level; `fx-guns` "scoped" |
| Kick and shake (trauma, smooth noise); "Screen shake" turns it off | done | `Camera.shake` / `kick`; `settings.screenShake` → `shakeScale`; effects kicks per gun, blasts by distance |

### Scale

| Bullet | State | Evidence |
| --- | --- | --- |
| 1 tile = 1 m; a soldier is a 0.3 m circle; corridors 2–4 tiles | done | `sim/types.ts`; `dust-yard.ts` |
| Solids low 0.9–1.0, wall 2.2, tall 3.0; all block movement; one 2.5D line rule for bullets, sight, blasts and light (a solid blocks a line only below its top: bullets and bots see and shoot over low solids) | sim done; fog of war, radar and light rows next ([tracks/heights.md](tracks/heights.md)) | `sim/map-types.ts` `SOLID_HEIGHT`; `sim/hitscan.ts` `traceLine`, `sim/los.ts` |

### The world

| Bullet | State | Evidence |
| --- | --- | --- |
| Materials: wind-rippled sand, packed earth, paving slabs, sandstone blocks with mortar and chipped corners, parapet trim, domes and vents, crates with planks / nails / a stencil, canvas awnings | done | `glsl/materials-floor.ts`, `-wall.ts` (`crateStencil`), `-top.ts`, `entity-props-roof.ts`, `entity-props.ts` (awnings are seen by the fog of war as the roof they hang from: `roofOut`, fix round); `walls`, `overview` |
| Props as SDF entities: palms swaying and casting canopy shadows, lanterns, a floodlight, barrels, a well, weapon racks | done | `entity-props*.ts`, `glsl/palm.ts`, `client/world-props.ts`; sun casters (`lighting-sun.ts`) and, since M6, light shadows (`m6-prop-shadows`) |
| Covered areas (arcade, tunnel): no sun, seen inside, lit by lanterns; the walk into the shade | done | `roofAt()` / `coveredAt()` in `lighting.ts`, eye adaptation in `systems/sky.ts`; `sig-shade` (exposure 1.0 → 1.44 inside) |

### Light

| Bullet | State | Evidence |
| --- | --- | --- |
| Sun: direction and colour by time of day, exact soft shadows marched through the height field (22° → ~5.4 tiles for 2.2 m), penumbra from the wall-distance field, nothing baked | done | `glsl/lighting-sun.ts`; world track review ("shadow lengths … 5.4 along it"), `overview` |
| Sky and bounce: hemisphere ambient × AO from the wall-distance field | done | `ambientLight`, `wallAO` in `lighting.ts` |
| Point, cone and flash lights that all cast shadows: muzzle flashes (~60 ms; by day a broad, flat wash, so the palm's shadow shows at golden hour, PLAN §8.1), explosions (~0.4 s), lamps (flicker), flashlights (cones), burning debris | done | `effects-guns.ts` (`FLASH_LIFE` 0.06), `effects-blasts.ts` (HE light 0.4 s; burning debris since M6), `map-lights.ts`, `rig/draw.ts` `addFlashlight`; `tests/integration-burning.test.ts`; `sig-night`, `fx-night`, `m6-prop-shadows` |
| Occlusion row per light (512 angles), one fetch per light per pixel | done | `render/occlusion.ts`, `occlusion-layout.ts`, `lightShadow()`; `occlusion` (GPU = CPU, 0 texels differ) |
| Up to 16 shadowing lights, culled by radius on the CPU | done | `MAX_LIGHTS`, `FrameBuilder` light budget; `perf` scenario (16 lights) |
| Time-of-day presets (noon, golden hour default, night) and a slider | done | `client/sky.ts` `TIME_PRESETS`; `ui-panel`; `overview`. Night in the arcade (fix round): its lanterns' pools stand apart, darker between than by day, and a shot lifts the room about a third (`LANTERN_NIGHT` in `map-lights.ts`, no night shade boost in `systems/sky.ts`; `night`, `fx-night`, `tests/world-lights.test.ts`) |

### Line of sight

| Bullet | State | Evidence |
| --- | --- | --- |
| Row 0 is the local player's view from eye height, 360°, blocked by walls | done | `glsl/occlusion.ts` row 0; `tests/world-sight.test.ts` |
| Outside it: darker, desaturated, cooler; enemies, their grenades and effects not drawn; explosion light spills | done | `lighting-fog.ts`; `systems/soldiers.ts` (fades hidden enemies), effects `hidden()`; `tests/effects-budget.test.ts` (fog of war) |
| A soft 150° forward focus cone | done | `FogView.focusCos` (`systems/fog.ts`) |
| One rule for everyone: the 2.5D line rule from the eye (soldiers seen eye to eye over low solids) + smoke | done: bots and flashbangs (`soldiersSee`, `lineOfSight` with heights); the player's screen too — enemies drawn eye to eye (`canSeeSoldier`), everything else at its height (`canSee(x, y, z)`), the fog's eye row a light's row from eye height (a low wall fogs only its dead zone), the radar the same ([tracks/heights.md](tracks/heights.md)) | `sim/los.ts`, `client/visibility.ts`, `client/sight.ts`, `glsl/occlusion.ts`, `glsl/lighting-fog.ts`; `tests/sim-heights.test.ts`, `tests/heights-sight.test.ts`, `tests/heights-light.test.ts`; scenarios `heights`, `heights-wall`, `heights-crate` |
| Sound made visible: unseen gunfire, explosions and running footsteps ring out faintly where they happened; switchable | done (M6) | `ui/ui-events.ts` (the one ping list; reach = the audio's `hearingRange`), `systems/hud-pings.ts` (glow kind `Front`, Sonic Sense's wavefront), the radar; `tests/integration-pings.test.ts`, `ui-events`; `m6-pings`, `ui-pings` |

### Effects catalogue ("What you see"; the "What you hear" column is the audio track's, all built)

| Event | State | Evidence |
| --- | --- | --- |
| Shot: star flash, shadowed flash light, smoke wisp, a tracer on every shot (brighter every 3rd), barrel kick | done | `effects-guns.ts`; `sig-burst`, `fx-burst` |
| Casing: brass to the right, bounces, glints, stays | done | `effects-guns.ts`, particle `walls`; `tests/effects-particles.test.ts`; `sig-burst` "brass-close" |
| Impact on a wall: sparks, dust, chips, a hole | done | `effects-impacts.ts`; holes stand on the face as lit particles (below) |
| Impact on the floor: sand spray or stone dust | done | `effects-impacts.ts`; `fx-impacts` |
| Hit on a body: blood mist, droplets landing as decals, a flinch | done | `effects-impacts.ts`, `rig/rig.ts` `onHit`; `fx-impacts`, `soldier-hit` |
| Near miss: a tracer streaks past, a slight flinch | done | `onWhizz` in `effects-guns.ts` |
| Reload: the magazine drops and stays, hands, bolt | done | `effects-guns.ts` (`magAnchor`), `rig/reloads.ts`; `soldier-reload`, `fx-impacts` "mag-dropped" |
| HE: fireball, shockwave warping the screen, dust ring, debris, scorch, big shadowed light, heavy shake | done | `effects-blasts.ts`; `sig-bank` |
| Flashbang: white light, whiteout for players facing it, afterimage | done | `effects-blasts.ts`, `effects-post.ts`; `fx-flash` |
| Smoke: a lit cloud that swells for 2 s, drifts and blocks sight ~15 s | done | `effects-blasts.ts` (`smokeExtent`), `sim/los.ts`, the drift in the sim state (`SMOKE_DRIFT`, `sim/blast.ts`; `tests/smoke-drift.test.ts`); `fx-smoke`, `fight` |
| Death: falls along the killing shot, the weapon flies loose, a blood pool spreads | done | `rig/death.ts`, `sim/drops.ts`, `effects-impacts.ts`; `fx-death`, `soldier-hit` |
| Footstep: dust on sand, prints that fade; walking silent | done | `effects-impacts.ts`, `effects-decals.ts`; `fx-steps` |
| Idle world: motes in sunbeams, heat shimmer at noon, fronds swaying, lamps flickering, moths at night (wind, birds, crickets) | done | `systems/ambience.ts`, `systems/sky.ts` (haze), `world-props.ts` (sway, flicker), `audio/ambience.ts` |
| Decals in a world-space map at 16 texels per tile (blood, scorch, holes, prints) | done | `render/decals.ts`; `tests/effects-decals.test.ts` |
| Bullet holes on wall faces in a per-face atlas (stretch goal) | done | the wall-face decal layer (`render/face-decals.ts`): an atlas of face slots given only to marked faces, read by the scene where it shades a face; it also holds the blood splashed behind a shot body and HE soot (`tests/effects-face-decals.test.ts`, `effects-wall-splash.test.ts`; `blood-walls`). Holes in palm trunks and poles stay particles. From straight above a face is foreshortened, so its marks show best near the screen edges |

### Post-processing

| Bullet | State | Evidence |
| --- | --- | --- |
| HDR, six-level dual-filter bloom, ACES, chromatic aberration, vignette, grain, flash and fade; shock distortion driven by explosions | done | `render/renderer.ts`, `glsl/post.ts`; `sig-bank` "shockwave" |
| Flashbang whiteout with an afterimage | done | `effects-post.ts`; `fx-flash` |
| Damage vignette with direction arcs, low-HP desaturation | done | `effects-post.ts` (up to 4 arcs), `glsl/post.ts`; `fx-impacts` (checks the arc points east) |
| Sniper scope mask | done | `glsl/post.ts`; `fx-guns` |
| Heat haze near fire and explosions | done | `TimedShocks.haze` (3.4 s), noon haze in `systems/sky.ts` |
| Optional crosshair hit flash | done | `settings.hitFlash`, `ui/crosshair.ts` |

## §4 Gameplay in the sandbox

### Controls

| Input | State | Evidence |
| --- | --- | --- |
| `WASD` move (world-aligned); mouse aim (the soldier faces the cursor) | done | `core/input.ts`, `client/controls.ts`; `live` |
| Left click fire / hold-and-release to throw (arc shown while held) | done | `live` ("holding left mouse pulls the pin", "releasing throws"); `sig-bank` "arc" |
| Right click: scope, knife stab, grenade lob | done | `sim/weapons.ts`, `melee.ts`, `grenades.ts`; `live` chord check, `soldier-throw`, `fx-guns` |
| `R` reload; `1 2 3 4` (4 again cycles HE / flash / smoke); wheel / `Q` next / last; `Shift` walk; `E` use; `F` flashlight | done | `tests/integration-controls.test.ts`; `live` (each one reaches its sim event); `sig-night` (F toggles on, off, on through the real key) |
| `Tab` scoreboard; `F1` / `` ` `` sandbox panel; `Esc` pause (resume, settings, restart) | done | `ui/game-ui.ts`, `ui/menus.ts`; `ui-score`, `ui-panel`, `ui-pause`, `ui-live` |
| Free cursor drawn as a crosshair showing the spread | done | `ui/crosshair.ts` (`spreadCone`); `ui-hud` |
| Gamepad: left stick move, right stick aim, triggers fire and throw | done | `PAD_BINDINGS` (RT fire, LT alt), `Input.aimStick`; `tests/ui-controls.test.ts` |

### Movement

| Bullet | State | Evidence |
| --- | --- | --- |
| Run 4.4–5.0 m/s by weapon (knife fastest, sniper slowest); walk is half | done | `runSpeed` in `weapons-data.ts` (knife 5.0, Longshot 4.4), `MOVE.walkFactor` 0.5 |
| Acceleration ~40 m/s², a short stop, counter-strafing | done | `MOVE.accel` 40, braking in `sim/soldiers.ts`; `tests/sim-movement.test.ts` |
| Moving costs accuracy by speed; standing or walking is accurate | done | `sim/spread.ts`; `tests/sim-accuracy.test.ts` |

### Weapons

| Bullet | State | Evidence |
| --- | --- | --- |
| The table: Carbine 34 / 600 rpm / 30+90 / 2.4 s; Scattergun 9 × 12 / 70 rpm / 7+28 / shells; Longshot 110 / 40 rpm / 5+20 / 3.2 s; Sidearm 26 / ≤ 400 rpm / 12+36 / 1.8 s; Knife 45 / 65; grenades (HE up to 95) | done | `sim/weapons-data.ts`; `tests/sim-weapons.test.ts` |
| Hitscan: DDA through the tiles, then circles; the tracer is a visual at ~300 m/s (was 80: hits showed with the round still in the air) | done | `sim/hitscan.ts`; `tests/sim-hitscan.test.ts`; `client/tracer.ts` (the effects, sounds, rig, ui and — for the local player — the damage arc, HUD health and hurt sound follow it on one clock: `tests/integration-tracer.test.ts`, `integration-hit-timing`, `integration-hurt-timing`) |
| Spread grows per shot and recovers; fixed recoil pattern + seeded jitter; the crosshair shows it | done | `sim/spread.ts`, `shotJitter`; `tests/sim-weapons.test.ts`, `sim-gunplay-determinism` |
| Damage falls off with distance; 100 HP; armour (a sandbox toggle) absorbs half | done | `sim/damage.ts` (`falloffDamage`, `ARMOUR_ABSORB` 0.5); `tests/sim-damage.test.ts` |

### Grenades

| Bullet | State | Evidence |
| --- | --- | --- |
| Full throw ~14 m/s at 18°, lob ~7 m/s at 35°; the predicted arc drawn as dots, bounces included | done | `THROW` in `grenade-physics.ts`, `predictArc`; `effects-grenades.ts`; `sig-bank` "arc" |
| 2.5D physics, 4 sub-steps per tick, never tunnels | done | `stepGrenadeBody`; `tests/sim-grenade-physics.test.ts` |
| Bounces off wall faces (~0.5) and the floor (~0.35, friction), rolls to a stop; lands on crates and rolls off; sounds and sparks by surface | done | same; `tests/sim-grenade-bodies.test.ts`; `integration-dust-yard` (every random throw rests); `sig-bank` (5 bounces into the corner) |
| HE 1.6 s, 4.5 m, walls block damage; flashbang 1.4 s by facing and sight; smoke at rest (or 1.5 s), 3.5 m for 15 s, blocks sight for bots too | done | `sim/blast.ts`, `sim/smoke.ts`, `sim/los.ts`; `tests/sim-grenades.test.ts`, `smoke.test.ts` |

### Targets and bots

| Bullet | State | Evidence |
| --- | --- | --- |
| Firing range: dummies at 5, 10, 20, 35 m; floating damage numbers (toggle) | done | `RANGE` in `dust-yard.ts` (a lane per dummy, a plank platform that is a lookout: the camera reaches the 35 m dummy, `client/systems/lookout.ts`), `sim/dummies.ts`; `ui/floaters.ts`, `settings.damageNumbers`; `tests/world-range.test.ts`; `range`, `ui-fight`, `fx-impacts` |
| Bots patrol with A* between points | done | `bot-nav.ts`, `sim/pathfinding.ts`; `tests/sim-bot-nav.test.ts`, `integration-dust-yard` (every area visited) |
| Engage: react after 250–400 ms, limited turn rate, bursts with shrinking aim error, strafing between bursts | done | `BOT` in `bots.ts`; `tests/sim-bots.test.ts`; on long sightlines they close in (M6: `BOT.fireRange`, the sidearm while the primary is out of reach; `tests/integration-bots.test.ts`) |
| Search where the enemy was last seen or heard | done | `search()` in `bots.ts`, hearing in `bot-senses.ts` |
| Die, drop the weapon, respawn after a few seconds; teams by uniform and name tag | done | `sim/respawn.ts`, `drops.ts`; `entity-soldier-parts.ts` (team looks), `ui/floaters.ts` (tags) |
| At night bots carry their flashlights | done (M6) | `rules.botFlashlights`, `flashlightsAt`; `tests/integration-night.test.ts`; `sig-night` |
| You respawn at your spawn (Space, or 3 s); the kill feed top right | done | `sim/respawn.ts`; `ui/killfeed.ts`; `ui-respawn`, `ui-fight` |

### HUD

| Bullet | State | Evidence |
| --- | --- | --- |
| Health and armour, ammo (mag │ reserve), weapon name, crosshair with hit markers, kill feed | done | `ui/hud-view.ts`, `crosshair.ts`, `killfeed.ts`; `ui-hud`, `ui-fight` |
| Round radar: line of sight, teammates, recent sound pings | done | `ui/radar.ts` (reads the one ping list); `ui-pings`, `m6-pings` |
| Sonic Sense's design language in a warmer palette | done | `src/styles.css`, `ui/css/*` |

### Sandbox panel

| Bullet | State | Evidence |
| --- | --- | --- |
| Time of day (presets and slider), fog of war and sound pings, god mode, infinite ammo and grenades, armour, bots per team / AI / fire, slow motion 1× ½× ¼× | done | `ui/sandbox-panel.ts`; `ui-panel` checks each one's effect in the game |
| Debug views: hitboxes, bullet rays, occlusion rows, light count, frame timings | done | `ui/debug-overlay.ts`; `ui-debug` (the occlusion view walks the tiles only: prop cuts in the light rows are not drawn in it) |

## Milestone "done when"s (§7) and verification (§9)

| Item | State | Evidence |
| --- | --- | --- |
| M6: a night firefight screenshot | done | `sig-night` "firefight-*" (tracers, flashes, cones, a kill, damage numbers in the tunnel at night) |
| M6: every toggle works | done | `ui-panel` (each control's effect in the game), `live` (every key), `sig-night` (F) |
| M6: 60 fps on the target machine | measured by the perf track | `perf` scenario (3 v 3, smoke + HE, 16 lights, ~3,000 particles, 720p and 1080p, per-pass GPU times); `perf-live`, `perf-cpu` |
| §8 signature moments, stills and a recorded clip each | done (M6) | `sig-burst`, `sig-bank`, `sig-shade`, `sig-night`, `sig-body` (`SHOT_VIDEO=1` → `<dir>/<name>.webm`) |
| §9 tests: determinism, collision, hitscan, timings, recoil, grenade physics, LOS vs CPU ray, falloff and walls, A*, parser, bot soak | done | `tests/sim*.test.ts`, `collision`, `world-sight`, `map-parser`, `sim-bot-soak`, `integration-dust-yard` |
| §9 visual: scenarios fail on any console error | done | `tools/shot.ts` (exit code 1 on a browser error or a failed check) |

## What is left

- **Marks on wall faces** (holes, blood, soot) now live in the per-face atlas, but a face seen from straight above is
  foreshortened: they read near the screen edges, hardly under the camera.
- **Casters are culled for the sun** (`cullCasters`): a prop just off screen whose sun shadow does not reach the view
  is not in the frame, so it cannot shade a light pool on screen.
- **Low cover in the fog of war**: the sim sees and shoots over low solids (PLAN §3 "Scale"); the eye row, `canSee`
  and the radar do not yet ([tracks/heights.md](tracks/heights.md) lists the client half).
- **Props in the line rule** (fix round): palm trunks and the floodlight's pole are thin posts every line meets
  (`GameMap.stems`: bullets strike them, sight, blasts and flashbangs stop at them; the eye row cuts at the same posts,
  `stemCut`). Props under chest height (barrels, the well, racks, sign boards) stay out of it: bullets and eye-to-eye
  sight pass over them, but the floor just behind them is not hidden and they shield no grenade on the floor. A
  grenade resting on a crate top counts as hidden (`canSee` asks about floor points).
- **60 fps on the target machine**: the perf track's numbers are the record (`perf` scenario); this pass did not
  re-measure.
