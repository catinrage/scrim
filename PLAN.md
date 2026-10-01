# Echo Strike — plan

> **Historical.** Written when the project was called Echo Strike (now **Scrim**); the sandbox it plans is finished.
> Names here are the old ones: `window.__echo` is now `window.__scrim`.

A top-down tactical shooter in the spirit of **CS2D**: teams, guns, grenades, tight rooms and long sightlines. It is
drawn the way **Sonic Sense** is drawn: the same overhead perspective camera, the same walls that rise out of the floor in
3D, the same hand-built procedural materials and characters, and the same lighting and post-processing, now tuned for a
sunlit desert, a dim arcade, and night fights lit only by lamps and muzzle flashes.

The name nods to both parents: *Echo* (Sonic Sense's creature, and its sound made visible) and *Strike*.

> **Sonic Sense lives at `/home/catinrage/projects/game/sonic-sense`.** Look at it (run it, read its shaders) for every
> visual decision, and copy its code in rather than rewriting it — §6 maps each file. `CLAUDE.md` has the short version.

This document covers the **first stage only: a sandbox prototype**. It is not a finished game. We want one handsome map,
one player with basic controls, guns, grenades, a few dummies and bots, and the visual effects that make firing a rifle
feel great, so we can agree on the look and feel before building rounds, economy or multiplayer.

---

## 1. Goals of the sandbox

**In scope**

- One map, "Dust Yard": a sunlit courtyard, a covered arcade, a dark tunnel, a firing range and a grenade yard.
- Movement, aiming at the mouse, walking quietly, collisions.
- Guns: rifle, pistol, shotgun, sniper, knife. Firing, spread and recoil, reloads and weapon switching.
- Grenades that arc, bounce off walls and floors, and roll to a stop: HE, flashbang and smoke.
- A procedurally animated soldier: feet that step, hips and shoulders that twist, arms that hold each weapon, recoil,
  reloads and deaths.
- Light: sun and sky, time of day (noon, golden hour, night), soft wall shadows, lights that cast shadows (lamps, muzzle
  flashes, explosions, flashlights).
- Line of sight: walls hide what the player cannot see (CS2D-style fog of war).
- Effects: tracers, muzzle flashes, shell casings, impacts, blood and scorch marks that stay, smoke, explosions,
  shockwaves, dust.
- Sound: synthesized gunshots, echoes off nearby walls, footsteps, reloads, bounces, explosions.
- Training dummies and simple bots that patrol, see you, shoot back and die.
- A sandbox panel: time of day, fog of war, god mode, infinite ammo, spawn bots, slow motion, debug overlays.

**Not yet** (see §11): rounds and game modes, money and buy menu, multiplayer, more maps, a map editor, progression,
menus beyond pause and settings.

**Built for later anyway.** The simulation runs at a fixed tick, is driven only by player *commands*, and never touches
the DOM or WebGL. That way, when multiplayer comes, the same code runs on a Bun WebSocket server.

---

## 2. Pillars

1. **It must feel good in the hands.** Movement is snappy with a little weight, shots land where the crosshair is, and
   feedback is instant (kick, flash, sound, hit marker). Standing still or walking makes you accurate; running makes
   you wild.
2. **Readable at a glance.** Top-down clarity comes first: team silhouettes, a crosshair that shows spread, grenade
   arcs you can predict, and walls that obviously block sight.
3. **Spectacle from light.** Every shot is a light source. Muzzle flashes throw shadows across the yard, tracers bloom,
   explosions light up whole rooms. At night the game becomes Sonic Sense with guns.
4. **Runs at 60 fps** at 1080p on a mid-range GPU, with the adaptive resolution Sonic Sense already uses.

---

## 3. The look

### Camera — the Sonic Sense camera, unchanged in character

- The camera looks straight down with a perspective projection, so walls show their sides as you move and tall
  buildings lean away from the centre of the screen.
- Sonic Sense uses `CAMERA_HEIGHT 17` over a 12.5-tile view, a vertical field of view of about 40°. We keep that angle
  but show a bit more of the map, which a shooter needs: about 15 tiles tall (27 wide at 16:9), with the camera around
  20.4 high. Both numbers are tunable in the sandbox.
- The camera leans toward the cursor (about 30% of the way, capped around 5 tiles) so you see where you aim. A sniper
  scope pushes the view far along the aim line.
- Kick and shake reuse Sonic Sense's trauma-based shake with smooth noise: rifle recoil gives small kicks, explosions
  give a big jolt, and "Screen shake" in settings turns it off.

### Scale

- 1 tile = 1 m. A soldier is a 0.3 m-radius circle. Corridors are 2–4 tiles wide.
- Solid tiles come in three heights. Every one blocks movement:
  - **low**, 0.9–1.0: crates, sandbags, low walls
  - **wall**, 2.2
  - **tall**, 3.0: building blocks with flat roofs, trim and domes
- **One 2.5D rule for every line** (bullets, sight, blasts, light): a solid tile blocks a line only where the line's
  height at that tile is below the tile's top. Bullets fly level at chest height (1.2 m) and eyes are at 1.6 m, so a
  low solid is cover you can see, shoot and throw over (and be shot over); walls and tall blocks stop all of it. A
  grenade on the floor behind a low wall is shielded by it; one on its top is not. Grenades fly over low solids and
  land on them (§4). A line that comes down into a low block meets its top.

### The world: "Dust Yard"

- **Materials**, built procedurally in the scene shader the way Sonic Sense builds its flagstones and bricks:
  - wind-rippled sand, with darker patches and pebbles
  - packed-earth paths and worn paving slabs (reusing the slab layout and chipped-edge code)
  - sandstone block walls with mortar, weathering and chipped corners
  - wall tops with parapet trim, and domes and vents on the roofs
  - wooden crates with planks, nails and a stencil
  - canvas awnings
- **Props**, drawn as SDF entities like Sonic Sense's crystals and bells: palm trees whose fronds sway above the
  ground and cast canopy shadows, lamps (lanterns in the arcade, a floodlight in the yard), barrels, a well, and
  weapon racks.
- **Covered areas.** The arcade and the tunnel have floor tiles flagged "covered": the sun doesn't reach them, as if
  roofed, but the camera still sees inside. Stepping from the blazing courtyard into the shade, lit by hanging
  lanterns, is one of the moments we build for.

### Light

Sonic Sense lights the world only with sound. Echo Strike lights it with a sun and a sky, then adds real lights on top.
All of this lives in one GLSL module (`lighting`) shared by the floor and walls, the characters, and lit particles, the
same way Sonic Sense shares its `SONAR` module.

- **Sun.** Direction and colour come from the time of day. Shadows are exact and soft: for each pixel, a short ray is
  marched toward the sun through the same tile height field the camera ray uses.
  - At 22° elevation (golden hour), a 2.2 m wall casts a shadow about 5.4 tiles long; the ray clears even the tallest
    walls within about 10 tile steps.
  - Soft edges come from the wall-distance texture Sonic Sense already builds (a penumbra from the closest approach).
  - Nothing is baked, so opening a door later (or destroying a wall) just works.
- **Sky and bounce.** A hemisphere ambient (sky colour from above, warm sand bounce from below) times ambient occlusion
  from the wall-distance field, so wall bases and corners darken naturally.
- **Point, cone and flash lights**, which all cast shadows:
  - muzzle flashes (about 60 ms, warm)
  - explosions (about 0.4 s, huge)
  - lamps (steady, with a slight flicker)
  - flashlights at night (cones)
  - burning debris
  - *How shadows work:* each frame a tiny GPU pass writes an **occlusion row** per light (512 angles: how far light
    travels in that direction before hitting a wall at least as tall as the light, and the low run it passes over).
    A low block's shadow is the line rule of "Scale": the floor behind it is dark where the line from the light
    passes below its top, lit beyond; the light's own tile counts, so a flashlight held over a crate shadows the floor
    behind it however close you stand. The scene and entity shaders then read two texels per light per pixel.
  - *Budget:* up to 16 shadowing lights at once, culled by radius on the CPU, typically 2–6 live.
- **Time-of-day presets** (plus a slider in the sandbox panel):
  - **Noon**: white-gold light, high sun, short hard shadows, bleached sand.
  - **Golden hour** (default): low orange sun, long violet shadows. This is the CS2D screenshot's look, made real.
  - **Night**: cold moonlight, lamps and flashlights. Muzzle flashes light whole rooms, and this is where the Sonic
    Sense mood returns.

### Line of sight (fog of war)

- Row 0 of the occlusion pass is the local player's view from eye height (360°), built like a light's row: walls
  stop it, and a low wall hides only the floor in its shadow — from the eye at 1.6 m over a 0.95 m wall, about 2.5
  times as far as the wall's far edge — then the floor is seen again.
- Outside it the world is still drawn, but darker, desaturated and cooler. Enemies, their grenades and their effects
  there are not drawn at all. Explosion light still spills into view.
- A soft 150° forward "focus" cone makes the space behind you slightly dimmer, without hiding it.
- **One rule for everyone** (the sim's `lineOfSight`): the 2.5D line rule of "Scale" from the eye (1.6 m) — soldiers
  see each other eye to eye over low solids, never through walls or tall blocks; the floor just behind a low wall is
  in its shadow — and a dense smoke cloud hides what lies more than 0.75 m into it. The player's screen follows it
  exactly: an enemy is drawn when the two see each other eye to eye (so whoever can shoot you over a low wall is on
  your screen, and you can shoot back), everything else at its own height (a muzzle flash over a low wall is seen, a
  grenade at its foot is not); the radar lights the same area. Bullets and HE blasts **carve
  holes through smoke** for a moment (CS2-style: see the effects table), and the rule honours them — the fog of war,
  bots and flashbangs alike see down a fresh tunnel.
- **Bots see what a player would see** (fair vision): only enemies on their own "screen" — the 16:9 view a player
  standing where the bot stands would have (15 m tall at the default zoom, the view height setting pushes it),
  leaned toward where it aims as the camera leans toward the cursor — and in line of sight. So a bot never sees, or
  shoots, anyone who could not see it back. Hearing only sends a bot to look.
- **Sound made visible** (the Sonic Sense signature): gunfire, explosions and running footsteps you cannot see appear
  as a brief ring where they happened, like Sonic Sense's sound fronts but faint. You hear fights through walls, just
  as the audio does. It can be switched off.

### Effects catalogue

| Event | What you see | What you hear |
| --- | --- | --- |
| Shot | Star-shaped muzzle flash sprite; a shadow-casting flash light; smoke wisp; a tracer on every shot (brighter every third round); the barrel kicks | Layered synthesized shot (transient, body, thump, tail); echoes from nearby walls; distant shots low-passed and delayed by distance (sound travels ~343 m/s) |
| Casing | A brass casing ejected to the right that bounces on the floor and off walls, glints in lights, and stays a while | A tinkle on stone, a thud on sand |
| Impact on a wall | Sparks, a dust puff, stone chips that bounce, a bullet hole decal | A crack; a ricochet whine sometimes |
| Impact on the floor | A sand spray, or a dust puff on stone | Thud |
| Hit on a body | Blood mist, droplets that land as decals, a flinch | A wet hit; your own hits get a hit-marker tick |
| Near miss | A tracer streaks past you | A whizz-by, with a slight camera flinch |
| Reload | The magazine drops (it stays on the floor), the hand moves to the rifle, the bolt is pulled | Mag out, mag in, bolt |
| HE grenade | Fireball (glow and lit smoke), a shockwave ring warping the screen, a ground dust ring, bouncing debris, a scorch decal, a big light flash with shadows, heavy shake. The blast **shoves loose things** away from it with a bit of lift, harder the nearer they are (none beyond 6 m, none through walls): weapons on the floor and grenades fly, tumble and settle (sim); corpses slide and turn, casings, magazines, chips and debris scatter (client, by the same rule). Living soldiers get no knockback, only the flinch and shake. It **blows a hole in any smoke** it reaches (its radius), which fills back in over about 3 s | A boom with echoes, then falling debris |
| Flashbang | A white flash light; the screen whites out for players facing it, with a fading afterimage | A bang, then ringing that muffles everything |
| Smoke | A thick lit smoke cloud that swells for 2 s, drifts and blocks sight for about 15 s. **Bullets carve it** (CS2): every bullet through a cloud leaves a clean tunnel along its line (about 0.45 m across) that swirls closed over about 1.75 s, and you — and bots — can see down it meanwhile; hitscan damage ignores smoke as before | A hiss |
| Death | The body falls along the killing shot, the weapon flies loose, and a blood pool spreads | A thud |
| Footstep | A dust puff on sand; footprints that fade | Surface-dependent (sand, stone, wood); walking is silent |
| Idle world | Dust motes in sunbeams, heat shimmer at noon, palm fronds swaying, lamps flickering, moths at night | Wind; distant birds by day and crickets by night |

Decals (blood, scorch, bullet holes, footprints) are stamped into a **world-space decal map** at 16 texels per tile,
which the scene shader reads for floors and roofs. Bullet holes on wall *faces* use a small per-face atlas (a stretch
goal inside M3).

### Post-processing

The Sonic Sense chain is kept almost as is: HDR target, a six-level dual-filter bloom, ACES tone mapping, chromatic
aberration, vignette, film grain, flash and fade, and the quarter-resolution **shock distortion** pass, now driven by
explosions instead of sound fields.

New pieces:

- Flashbang whiteout with an afterimage.
- A damage vignette with direction arcs, plus low-HP desaturation. This reuses Sonic Sense's "danger" pulse.
- A sniper scope mask.
- Heat haze near fire and explosions.
- An optional hit-flash on the crosshair.

---

## 4. Gameplay in the sandbox

### Controls

| Input | Action |
| --- | --- |
| `W A S D` | Move (world-aligned; the camera never rotates) |
| Mouse | Aim: the soldier turns to face the cursor |
| Left click | Fire, or throw the held grenade where the cursor is (hold to see the arc, release to throw) |
| Right click | Alternate: sniper scope, knife heavy stab (nothing with a grenade in hand) |
| `R` | Reload |
| `1` `2` `3` `4` | Primary, sidearm, knife, grenades (press `4` again to cycle HE, flash, smoke) |
| Mouse wheel / `Q` | Next weapon / last weapon |
| `Shift` | Walk: slower, silent, more accurate |
| `E` | Use: pick up a weapon from the floor or a rack |
| `F` | Flashlight (at night) |
| `Tab` | Scoreboard (kills and deaths in the sandbox) |
| `F1` or `` ` `` | Sandbox panel |
| `Esc` | Pause (reusing Sonic Sense's menu style: resume, settings, restart) |

The cursor stays visible (no pointer lock) and is drawn as a crosshair that shows the current spread. A gamepad works
too: left stick to move, right stick to aim, triggers to fire and throw.

### Movement

- Run about 4.4–5.0 m/s depending on the weapon (knife fastest, sniper slowest). Walking is half speed.
- Acceleration is about 40 m/s², with a short stop: counter-strafing works, CS-style.
- Moving makes you less accurate, scaled by speed. Standing still or walking is accurate, which is the core skill.

### Weapons (first set; names are placeholders — see Open questions)

| Slot | Weapon | Mode | Damage | Rate | Mag / reserve | Reload | Character |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Carbine** (rifle) | auto | 34 | 600 rpm | 30 / 90 | 2.4 s | Tight first shot, recoil climbs in a learnable pattern |
| 1 | **Scattergun** (shotgun) | pump | 9 × 12 pellets | 70 rpm | 7 / 28 | shell by shell | Deadly close, useless far |
| 1 | **Longshot** (sniper) | bolt | 110 | 40 rpm | 5 / 20 | 3.2 s | Perfect when scoped and still; wild otherwise |
| 2 | **Sidearm** (pistol) | semi | 26 | ≤ 400 rpm | 12 / 36 | 1.8 s | Quick draw, spammable with a penalty |
| 3 | **Knife** | melee | 45 slash / 65 stab | — | — | — | Fastest movement |
| 4 | **HE / Flash / Smoke** | throw | up to 95 (HE, falls off, blocked by walls) | — | 1 each (infinite in the sandbox) | — | See below |

- **Hitscan.** Bullets are instant: a level ray at chest height through the tiles (DDA) under the line rule of §3
  "Scale" (over low cover, into walls), then circles for bodies. The tracer is only a visual, flying at about
  **300 m/s**: a bright streak that crosses the screen in two or three frames, so a hit feels instant. (It first flew
  at 80 m/s, slow enough to follow, but then a target across the courtyard was hurt while the round was plainly still
  in the air.) Everything a hit means is shown when its tracer arrives, on the tracer's own clock — the sparks and
  blood, the impact and hurt sounds, the target's flinch and fall, the hit marker, damage number and kill-feed row,
  a name tag's health, and when an enemy hits you, your damage flash and arc, your health on the HUD and "down" —
  while the sim stays authoritative. The sandbox's 0.25× slow motion slows the tracer too, to admire it.
- **Spread and recoil.** Spread grows with each shot and recovers over time. Each weapon has a fixed recoil pattern
  plus small seeded jitter, so shots can be reproduced in tests. The crosshair shows the current spread.
- **Damage.** Damage falls off with distance per weapon. 100 HP; armour (0–100, a sandbox toggle) absorbs half.

### Grenades — "they bounce off the walls"

- **Throwing: one throw, aimed at the cursor.** Hold left click to pull the pin and see the arc, release to throw.
  Every throw leaves at the same low angle (18° up, from chest height); its strength is how far the cursor is, up to
  16 m: the launch speed is solved with the sim's own physics so that on open flat ground the grenade ends at the
  cursor — it comes to rest there, or, thrown far and still rolling when its fuse runs out, goes off there. Walls and
  props then deflect it naturally (a bank shot is aiming past the wall). The strongest throw (14 m/s) peaks at
  2.16 m: over crates and low walls, never over a 2.2 m wall. Running does not add to the throw. The predicted arc
  is drawn as dots while you hold the button, bounces included, ending where it will stop or go off.
- **Real 2.5D physics.** Each grenade has a position (x, y, height z) and a velocity, gravity pulls it down, and it runs
  4 sub-steps per tick so it never tunnels through a wall.
  - It bounces off wall faces (restitution about 0.5) and off the floor (about 0.35, losing speed to friction), then
    rolls to a stop.
  - It can land on crates and low walls and roll off their edges.
  - Bounce sounds and sparks depend on what it hits.
- **HE.** Blows 1.6 s after the throw, with a 4.5 m radius; walls block the damage. It shoves weapons on the floor,
  grenades, corpses and debris away from it (none through walls), and blows a hole in smoke that fills back in.
- **Flashbang.** Blows after 1.4 s. How white your screen goes depends on how directly you faced it and whether you
  could see it. Bots are blinded by the same amount (below).
- **Smoke.** Starts when it comes to rest (or after 1.5 s at most) and fills a 3.5 m radius for 15 s. It blocks line of
  sight, for bots too. Bullets and blasts carve it open for a moment (CS2).

### Targets and bots

- **Firing range.** Dummies at 5, 10, 20 and 35 m. Toggleable floating damage numbers help tune the guns.
- **Bots**, with a simple state machine:
  - *patrol:* walk between points using A* on the tile grid (ported from Sonic Sense)
  - *engage:* once they see you they react after 250–400 ms, turn at a limited speed, and fire bursts with
    aim error that shrinks while they keep you in sight, strafing between bursts. They **see only what a player
    would have on screen** where they stand (the 16:9 view, leaned toward their aim like the camera), in line of
    sight — never from off your screen.
  - *search:* go to where you were last seen or heard (hearing never lets them fire at what they do not see)
  - *blind:* **flashbangs blind bots** as much as players, by how directly they faced it. Partly blinded, a bot's view
    shrinks, its aim wanders far wider and it turns slower; fully blinded (half a whiteout or more) it sees nothing and
    panics CS-style: it drops the fight, may spray wildly for a moment at where it last saw you, turns its face away
    and staggers back while the whiteout holds. When it can see again it searches, and must re-acquire you with a
    fresh reaction plus a short daze. The soldier shows it (forearm over the eyes, head turned away, a stagger).
  - They die, drop their weapon, and respawn after a few seconds. Teams are shown by uniform and name tag.
- **You** respawn at your team's spawn (sandbox: press `Space`, or wait 3 s). The kill feed runs top-right, CS2D-style.

### HUD (sketch)

```
 ╭──────╮                                                   Viper ⌐╦╤─ Player
 │radar │                                             Player ⌐═╦═ Dummy 3
 ╰──────╯


                                   ─┼─     (spread-sized crosshair, hit-marker ticks)


 ✚ 100   ◈ 50                                                 30 │ 90
 ███████████                                                  CARBINE
```

The HUD uses the same design language as Sonic Sense's (typography, glow and keycaps) in a warmer desert palette. The
round radar shows your line of sight, teammates and recent sound pings.

### Sandbox panel (`F1`)

Settings:

- time of day (preset buttons and a slider)
- fog of war and sound pings on or off
- god mode
- infinite ammo and grenades
- armour on or off
- bots: add or remove per team, AI on or off, bots fire or hold fire
- slow motion (1×, 0.5×, 0.25×, so you can admire a grenade or a tracer)

Debug views: hitboxes, bullet rays, occlusion rows, light count, frame timings.

---

## 5. Architecture

```
 Input ─► Command (one per 1/64 s tick) ─► Sim.step() ─► state + events
                                                │            │
                                  interpolate ◄─┘            ├─► Effects   (particles, decals, lights, shake)
                                  FrameBuilder                ├─► Audio     (spatial synthesis + wall echoes)
                                  Renderer                    └─► HUD       (kill feed, hit markers, ammo)

 later: the same Sim runs on a Bun WebSocket server; clients send Commands and receive snapshots,
        predicting their own soldier and interpolating everyone else.
```

- **Sim (`src/sim/`)**: plain TypeScript with no DOM or WebGL. It runs a fixed 64 Hz tick with a seeded RNG, so the
  same commands always give the same result (tested).
  - *In:* per-player `Command` = move vector, aim angle and distance, a button bitmask (fire, alt, reload, use, walk,
    flashlight), and the selected slot.
  - *Out:* state (soldiers, grenades, smoke clouds, dropped weapons, lights) and typed events (`shot`, `impact`, `hit`,
    `death`, `bounce`, `explode`, `flash`, `smoke`, `reload`, `step`, `pickup`, …), using Sonic Sense's typed emitter.
- **Client (`src/client/`)**:
  - The game loop is a fixed-timestep accumulator with render interpolation. Slow motion simply scales the accumulator.
  - The FrameBuilder turns state into draw lists, as Sonic Sense's `SceneBuilder` does.
  - Effects are event-driven, as in Sonic Sense's `effects.ts`.
  - Audio is event-driven, as in Sonic Sense's `AudioDirector`.
  - The HUD and panels are a DOM overlay.
- **Maps** are ASCII tile maps with a legend, the same parser pattern Sonic Sense uses for its chapters. The legend
  covers spawns, props, lamps, covered tiles, dummies and bot waypoints. A JSON format and an editor come later.

### Render pipeline, per frame

```
 1 occlusion rows   512 angles × (1 + lights): LOS from the eye, shadow reach per light   (tiny GPU pass)
 2 decal stamps     new blood / scorch / holes / footprints splatted into the world decal map (only when new)
 3 scene            full-screen ray-cast through the tile height field → material → lighting → fog of war (+ depth)
 4 entities         SDF soldiers, weapons, grenades, palms, domes, lamps — depth-tested, lit by the same lighting
 5 lit particles    smoke, dust, blood mist, debris — alpha, lit (sun, shadows, lights)
 6 glow particles   sparks, tracers, flashes, embers — additive
 7 shock + bloom    explosion shockwaves warp the image; six-level bloom
 8 composite        ACES, chromatic aberration, vignette, grain, flash/whiteout, damage, scope, fade
```

Per-frame data travels in one uniform buffer, as in Sonic Sense: camera, time, map size, sun and sky, the light list
(position and height, colour, radius, cone, occlusion row), the eye, and fog-of-war parameters.

### The soldier: how the body moves

This follows Sonic Sense's hunters: the rig is computed on the CPU, the model is drawn by an SDF shader, and joint
positions are passed through `uExtra`.

- **Legs follow movement, torso follows aim.** Each boot has a planted position. When the body moves past the stride,
  the foot lifts and swings to the next plant point ahead along the movement direction. Strafing and backpedalling
  look right with no special cases. This is the Warden's stepping logic with two legs.
- **Twist and sway.** Hips turn toward the movement direction and shoulders toward the aim, so the spine twists between
  them. The hips sway side to side with each step and the head bobs (a 1–2% scale pulse, which reads as height from
  above). The torso leans into acceleration and settles back.
- **Arms.** Two-bone IK from each shoulder to that weapon's grip points: rifle grip and foregrip, pistol two-handed,
  knife one-handed, grenade with the pin pulled and the arm cocked back.
  - Recoil pushes the gun back and rolls the shoulders.
  - Reloads are keyframed: off-hand to the magazine, magazine out, new magazine in, bolt.
  - Weapon switches lower the gun, swap and raise it.
- **Hits.** A spring on the torso and head gives the flinch.
- **Death.** A short fall along the killing shot, arms loose, the weapon thrown free as a pickup, then a corpse over a
  spreading blood pool (a decal).
- **Look.** Boots, legs, vest with pouches, backpack, sleeves and gloves, helmet or cap, and the gun, all built from
  SDFs with height-field normals and a rim light, like Echo. Two team looks for now (desert raiders vs a task force).
  Each soldier gets a contact shadow plus a sun shadow cast in the sun's direction, long at golden hour.

### Module layout (planned)

```
index.ts                 Bun.serve dev server (HTML import)
src/index.html, main.ts
src/core/                math, rng, events, input               (ported from Sonic Sense)
src/sim/                 sim, commands, map + parser, collision, hitscan, weapons, grenades,
                         damage, soldiers, bots, pathfinding, los
src/client/              game loop, frame builder, effects, camera, particles, rig (soldier poses)
src/render/              gl, renderer, level textures, occlusion, decals
src/render/glsl/         common, lighting, scene, materials, occlusion, decals, particles, post,
                         entity-common, entity-soldier, entity-weapon, entity-props
src/audio/               engine (ported), weapons, world sounds, director (events → sounds)
src/ui/                  hud, radar, kill feed, crosshair, pause/settings, sandbox panel
src/maps/                dust-yard
tests/                   sim determinism, collision, hitscan, grenades, weapons, bots, LOS, map
tools/                   build, shot (Playwright screenshots, ported)
```

Modules stay small, in the 200–400 lines typical of Sonic Sense.

---

## 6. What we take from Sonic Sense

| Sonic Sense | In Echo Strike |
| --- | --- |
| `core/events.ts`, `core/rng.ts`, `core/math.ts` | Copied as is |
| `core/input.ts` | Adapted: new bindings, mouse buttons and wheel, gamepad sticks for aim |
| `render/gl.ts` (programs, render targets, textures) | Copied as is |
| `render/renderer.ts` | Adapted. **Kept:** the parallel shader build queue, adaptive resolution, HDR, entity/particle plumbing and bloom. **Dropped:** sound fields and memory. **Added:** occlusion, decals, lit particles and lights |
| `glsl/common.ts` (header, noise, SDF helpers, `projectWorld`) | Kept; the uniform layout changes from waves to lights |
| `glsl/scene.ts` height-field ray cast and materials | Ray cast kept, extended to per-tile heights. The slab and brick material code is re-skinned for sandstone and sand, and the sonar shading is replaced by `lighting` |
| `glsl/sonar.ts` | Not used in the sandbox; its fronts return later as the sound-ping rings |
| `glsl/post.ts` (bloom, composite, shock) | Kept; shock is driven by explosions, plus new flash, damage and scope layers |
| `glsl/particles.ts` + `game/particles.ts` | Kept for additive particles, plus a lit alpha kind and bounces off walls (for casings and debris) |
| `glsl/entity-common.ts` (`over()` / `finish()` surfaces) | Kept, with `finish()` lit by `lighting` |
| Echo and the hunters (`entity-player`, `entity-warden`) | The technique (height-field normals, capsule limbs, CPU IK) carries over; the soldier, weapon and prop shaders are new |
| `game/camera.ts` | Adapted: aim look-ahead, recoil kicks, scope zoom |
| `game/collision.ts` (`moveCircle`), `game/pathfinding.ts` (A*) | Copied as is |
| `game/effects.ts`, `audio/director.ts` (events → FX and sound, `echoTaps` wall echoes) | Same pattern, new content |
| `audio/engine.ts` (buses, reverb, spatial channels, synthesis helpers) | Copied, with distance delay added |
| `audio/samples.ts` + manifest (generated samples with a synthesis fallback) | Later: gun and explosion samples can be generated the same way |
| `tools/build.ts`, `tools/shot.ts` (Playwright harness, live mode) | Adapted |
| Menu and HUD styling (fonts, keycaps, panels) | Reused for pause and settings; the HUD is new |
| `loader/` (the Worker loading scene) | Later: a loading scene of Dust Yard in the same spirit |

---

## 7. Milestones

Each milestone ends with something playable, green tests, `tsc`, a clean build, and screenshots from the shot harness.

**M0 — Skeleton**
- Project settings: DOM types; scripts `dev`, `build`, `test`, `typecheck`, `shot`.
- Bun dev server; the core, `gl` and renderer skeleton with the post chain.
- Camera with look-ahead; fixed-timestep loop with interpolation; `window.__echo` debug API; shot harness.
- *Done when:* a plain sand floor with extruded walls renders through the Sonic Sense camera, and a placeholder soldier
  (a disc) moves with WASD and faces the mouse, at 60 fps.

**M1 — The yard: world and light**
- Tile heights (low, wall, tall) and the desert materials.
- Sun with ray-marched soft shadows; sky and bounce with AO; time-of-day presets.
- Covered floors; lamps with occlusion-row shadows; dust motes; palms and domes.
- The whole Dust Yard map.
- *Done when:* noon and golden-hour screenshots show long soft wall shadows, bright sand, and a shaded arcade lit by
  lanterns.

**M2 — The soldier**
- Movement feel (acceleration, stop, walk) and collisions.
- The rig: planted feet, twist, sway, bob, lean, arm IK. The soldier shader with two team looks, and both shadows.
- Footsteps: sound by surface, dust puffs, footprints.
- *Done when:* walking, strafing, backpedalling and turning look natural at 0.25× speed.

**M3 — Gunplay**
- Weapons data; hitscan against walls and bodies; spread, recoil and moving inaccuracy.
- Reload, switching with draw times, the knife.
- Muzzle flash and its shadowed light; tracers; casings; impacts per surface; decals; blood; kick.
- Synthesized weapon sounds with wall echoes and whizz-bys.
- HUD: ammo, health, crosshair, hit markers, kill feed.
- *Done when:* a rifle burst at golden hour across the courtyard shows every effect in the table, and tests cover
  hitscan, rates, reloads and recoil.

**M4 — Grenades**
- Throw, predicted arc and physics; HE, flash and smoke with all their effects; damage behind walls; sounds.
- *Done when:* a grenade thrown into a corner bounces believably. Tests check reflection, energy loss, no tunnelling at
  top speed, and that it always comes to rest. The explosion frames look right.

**M5 — Targets and bots**
- Dummies on the range; bots with patrol, engage and search; deaths and dropped weapons; respawn; teams; scoreboard.
- *Done when:* a 3v3 skirmish runs cleanly. A test runs five simulated minutes of bots against bots: no NaNs, no stuck
  bots, and deaths happen.

**M6 — Line of sight, night, and the sandbox**
- Fog of war with enemies hidden out of sight, and sound pings.
- Night with flashlights (cone lights with shadows).
- The sandbox panel; a performance pass (adaptive resolution, light and particle budgets).
- *Done when:* a night firefight screenshot, every toggle works, and 60 fps holds on the target machine.

After M6 we review the sandbox together and decide what comes next (§11).

---

## 8. Signature moments (what "stunning" means, concretely)

The shot harness captures each of these, and each must look right in stills and in a recorded clip.

1. **Golden-hour burst.** A rifle is emptied across the courtyard. Each flash throws the palm's shadow across the sand,
   tracers streak and bloom, casings skitter across the paving, and the far wall sparks and chips.
2. **Bank shot.** A grenade clacks off two walls, hops a crate and rolls into a corner. Then the fireball, the
   shockwave bending the image, dust racing outward, and debris raining down, all with shadows.
3. **Into the shade.** You walk from blazing sand into the lantern-lit arcade. The eye adjusts, and dust drifts through
   the light at the arch.
4. **Night raid.** Flashlight cones sweep the tunnel; one shot lights the whole room for a frame.
5. **The body.** In slow motion, a soldier strafes, stops, turns and fires: the feet plant, the hips and shoulders
   twist, and the recoil rolls through the arms.

---

## 9. Testing and verification

- **`bun test`**:
  - sim determinism: the same commands give the same state hash
  - collision (circle against tiles)
  - hitscan DDA (walls, corners, bodies, over low cover)
  - weapon timings (rate, reload, switch), recoil pattern, spread growth and recovery
  - grenade physics (reflection angles, restitution, sub-stepping, rest, landing on crates)
  - LOS and occlusion rows (agreement with a CPU ray)
  - damage falloff and walls blocking explosions
  - A* for bots; the map parser
  - bot soak test
- **Visual**: shot-harness scenarios for each signature moment, capturing frames and a live video (both features
  already exist in Sonic Sense's harness), and failing on any console error.
- **Performance**: a perf scenario reporting frame times with 16 lights, 3,000 particles and six soldiers.
- **Every milestone**: `bunx tsc --noEmit` and `bun run build`.

---

## 10. Risks

| Risk | Mitigation |
| --- | --- |
| The scene shader gets too heavy (ray cast + sun shadow ray + lights) | Cap sun steps at 8 and light loops by radius; lights are culled on the CPU; adaptive resolution is ported; fallback: bake the static sun shadows into a world texture at load |
| Occlusion rows are 2D, so lights ignore wall height | Fine for lights below the wall tops, which is nearly all of them (flashes around 1 m, walls 2.2 m); explosions add a height check for roofs |
| SDF soldiers are hard to read at small size | Strong silhouettes, team colours on helmet and shoulders, a rim light, name tags; tune in M2 before building on them |
| Hidden information leaks once multiplayer comes | The server will only send what a player can see or hear; the LOS code lives in `sim/` for that reason |
| Scope creep | This plan's list is the sandbox; everything else waits for §11 |

---

## 11. After the sandbox (roadmap, not now)

1. Rounds: team deathmatch, then bomb defusal. Round timer, freeze time, economy and a buy menu.
2. **Multiplayer**: a Bun WebSocket server running the same `Sim` at 64 Hz; client prediction and reconciliation;
   interpolation; lag-compensated hitscan; visibility-based sending (no wall hacks by design).
3. More maps, and an in-browser map editor (tiles, props, lights, spawns) saving JSON.
4. Better bots: cover, grenades, teamwork.
5. Generated weapon and explosion samples (Sonic Sense's ElevenLabs pipeline and manifest), with synthesis as fallback.
6. A loading scene of Dust Yard (in the spirit of Sonic Sense's), menus, settings, cosmetics.

---

## 12. Open questions (with what I'd pick)

1. **Name.** "Echo Strike" (`echo-strike`). Keep it, or pick another?
2. **Default lighting.** Golden hour by day, with noon and night one click away in the sandbox.
3. **Fog of war.** On by default, CS2D-style: 360° sight blocked by walls, with a soft forward focus. The alternative is
   a strict view cone.
4. **Weapon names.** Generic archetypes (Carbine, Sidearm, Scattergun, Longshot) rather than real gun names.
5. **Aiming.** A free cursor with the camera leaning toward it (no pointer lock).
6. **Sound pings through walls.** On, faint, and switchable — the Sonic Sense touch.
7. **End goal.** Online multiplayer like CS2D. The sandbox is single player with bots but built so the sim can move to
   a server unchanged.
