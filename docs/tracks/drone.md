# Drone — the piloted quadcopter (Phase 7, third line)

The user asked for a drone "piloted by you, with the camera switching to the drone while your soldier stands
vulnerable"; ROADMAP › Decisions: it spots enemies for the team, drops a grenade and can be shot down. Built on the
seats framework as a **remote seat** (foundation decision 8, §3.8).

## How it plays

- **Launching.** The kit (`drone`, a deployable: key `6`, it cycles with the mines and the ammo box): hold left click
  0.9 s and the soldier sets the folded quad down half a metre ahead (only under open sky), kneels over its controller
  and flies it at once. Or **E at a drone station's table** (Dust Valley has one by each base: the task force's by the
  ops hut south of the helipad, the raiders' by the town's armoury): the soldier steps behind the table and flies the
  drone off its charging pad, standing. A launch that can't happen says exactly why (the gadgets playtest): the kit's
  hint "Can't launch under a roof" or "Can't launch: no room ahead" (sim/items/deploy.ts `deployBlocked`, and a press
  there is refused with that reason: `deployRefused`, the deny beep); a station's "Can't launch: battery charging ·
  N %", "… its drone is out", "… a new drone in N s".
- **The body stays.** The pilot kneels (or stands at the table) where it is, a body others see crouched over its
  controller and can shoot; a hit shows on the feed ("your soldier is hit") and the damage arcs still flash.
- **Flying.** The camera leaves the soldier for the drone, gliding over as it climbs; once it is up the screen is its
  camera's feed. `W A S D` push it (inertia: it closes on the asked speed at 2.6/s, pushing at most 16 m/s², leaning
  into each push), the mouse turns its nose and leans the view to look ahead, the wheel moves the height it holds a
  metre a notch (7–14 m; it climbs to 10). It flies above every block, roof and palm; it never leaves the map.
- **Handing back.** `E` (or `6`) returns control to the soldier at once; the drone flies home by itself and lands where
  it rose from — a kit's goes back into its owner's kit by itself as it touches down, wherever the owner is, ready to
  launch again (the gadgets playtest: `backInKit`; with its owner dead it lies there switched off until E picks it
  up, cleared after 90 s), a station's docks on its pad (out of the world), charges (flat to full in 25 s) and has its
  clamp restocked. The pilot dying or leaving sends it home the same way.
- **Battery and link.** 75 s of flight. The radio reaches 60 m from the controller in the open, a fifth less for each
  wall between them (a roof over the pilot counts); the feed is clear to 60 % of that and breaks up past it (static,
  macro-blocks, slipped bands; "signal weak"); half a second beyond it the link is lost: the feed cuts to snow
  ("SIGNAL LOST") and back to the soldier, and the drone falls. A flat battery drops it too.
- **Spotting.** Twice a second, every enemy within 55° of straight down (up to 24 m out), within the weather's
  visibility, whose head the camera sees from the sky — no roof over it, no palm crown's heart, no dense smoke round it
  — wears `spotted` for 1.2 s, dosed by the pilot: team sight shows it on the team's radar and in the mortar's
  targeting view. The feed brackets the enemies it sees. It sees in the dark (its gain), not under roofs.
- **Dropping.** Four HE grenades in the clamp (the sandbox's No reloads: never spent — the clamp is its magazine);
  left click lets one go (one every 0.8 s). It falls with the drone's own
  speed and goes off where it first strikes (the HE's blast on an impact fuze, `drone-he`), announcing itself with P4's
  `incoming`; the kill is the pilot's. The reticle under the drone shows where one let go of now would strike and how
  long it falls; the feed tracks the ones on their way down.
- **Shot down.** A body at altitude: a disc of 0.36 m, 0.14 m above and below its airframe, 40 hit points. Rounds
  aimed up at it strike it; level rounds pass under it. The player's aim takes a drone when the pointer is on it (a
  dashed red ring and its distance): the round rises to its height (`Command.aimZ`). Blasts reach it by their true
  distance (a grenade 10 m below does nothing). At no hit points it falls spinning, trailing smoke, its pilot's feed
  cut; it breaks on the ground with a flash, sparks and bits, and smokes as a wreck for 25 s. A row in the kill feed:
  "Kite [rifle] Player's drone". A station gets a new drone 40 s after losing one.
- **Bots** with no enemy soldier in sight that see a hostile drone (on their screen, the line up to it clear of roofs
  and crowns) or hear it within 20 m react, stand still and fire bursts up at it. An enemy soldier comes first.

## The feed

- **The camera:** follows the drone, 30 m of the world top to bottom at 10 m up (1.4 m more per metre it climbs),
  leaning a quarter of the way toward the pointer (6 m at most). The local eye is the drone's: the fog of war, and what
  is drawn of the enemy, follow `sky.ts`'s rule; roofs show solid (the roof layer's `sky`); the focus cone goes.
- **The look** (composite pass, `uPost9`, `glsl/post.ts droneFeed` / `feedTear`): a small sensor's colour (a little
  flat and cool), grain heavier in the dark, a video's sideways colour split, faint scanlines, a lens vignette; the
  static rising with the link (macro-blocks of the picture going coarse, bands slipping, snow in bands); a flash of snow
  as the feed comes up and a burst of it as the link is lost; at night the camera's gain lifts the picture (×1.9 at
  full dark), grey-green and grainy. Night vision, a gas mask, gas and fire on the soldier are not the feed's: off while
  it is up. `N` cycles its own camera off → night vision → thermal (`sim/drone/feed.ts`; the thermal goggles' view,
  glsl/post.ts `thermalView`: heat through smoke, not under roofs), the chip by REC reading CAM, NV or THERM.
- **The HUD** (`ui/drone-feed.ts`, the HUD's language): viewfinder corners, REC blinking with the flight's timecode,
  the camera's name; the compass tape; the height ladder (its height, and the one it holds); battery (share and time
  left), link (bars, the distance back to the pilot, the reach now), hull, speed; the payload and whether it may drop;
  the nadir cross, the drop reticle and its fall time, the falling grenades' impact rings; the pilot's diamond (an arrow
  at the edge when off screen); brackets on what it sees; warnings; the keys. The soldier's arms block and hints give
  way to it; the radar and the soldier's health stay.

## Looks and sounds

- **The quad** (model atlas, `client/looks/drone/models.ts`, drawn ×1.3): grey shell and black canopy, the olive
  battery strapped on top with its label, the GPS puck on its mast, two antennas raked back, four graphite arms, gunmetal
  motor bells with red caps; over each its rotor — a faint dark disc, the tip path, the blades ghosted and strobing
  round slowly (anim `spin`); red and green nav lights at the arm tips (halos that bloom at night; dark when switched
  off) and a white strobe blinking at the tail; the camera gimbal under the nose; the clamp and its grenades (two in its
  jaws while it holds any); landing skids. It leans into its pushes, tumbles as it falls, lies askew as a wreck.
  `quad-still`: the same with stopped props (on a pad, landed, wrecked). The kit in hand is the quad folded; the pilot
  holds a rugged controller with a lit screen; the station is a field table with the charging pad and its light
  (amber charging, green ready, red restocking), a laptop, a spare battery and an antenna mast.
- **Its shadow** (`render/glsl/entity-drone.ts`, mode 0): the quad's silhouette cast along the sun onto the ground,
  softened by its height, as dark as the sun's share of the light there. Mode 1: the lights' halos.
- **Aloft** (the playtest: over a wall or a roof only its frame showed, its rotors gone — their faint blur wrote the
  floor's depth, which a wall's top failed, and the canopies were drawn after it): in the air above every block
  (`CLEAR_HEIGHT`) and every canopy drawn (`overheadTop`), the airframe, its grenades and its lights' halos are drawn
  aloft (`EntityDraw.aloft`, `renderers/drone.ts droneAloft`): last, after the overhead layer and the particles, before
  the weather, its models' fringe and outline writing their depth at its height (`ModelPlace.aloft`: `uP[3].w < 0`,
  `gFringeZ`). Its shadow stays on the ground, under the roofs and crowns. Climbing past a crown, or on the ground, it
  is drawn with the soldiers as before.
- **On its own feed** (the gadgets playtest: "the model is not drawn once launched" — the renderer left its own
  pilot's airframe out, the feed being its camera): its pilot sees the quad in flight too, the feed's camera being a
  chase view well above it. An enemy's quad, its shadow and its pilot's controller are drawn only where the local eye
  sees them (the shadow and the controller used to show regardless).
- **Effects** (`client/systems/effects-drone.ts`): dust thrown out under it below 5.5 m (takeoff, landing), rain spray
  off its rotors, sparks and black chips when hit, smoke and sparks falling, the crash, the wreck's wisps.
- **Sounds:** its rotors' loop (`audio/drone-loops.ts`: four detuned saws beating, the downwash's hiss, the pitch rising
  as it works), placed at the drone with its height, the nearest three; its pilot hears it faintly over the feed.
  One-shots (`audio/synth-drone.ts`, the `drone` cue): the motors arming and spinning up, the clamp's servo and latch,
  an empty clamp's click, rounds cracking into it, the crash, the landing's wind-down, the link's hiss.

## Where things are

| Path | What |
| --- | --- |
| `src/sim/drone/types.ts` | `DroneDef`, `DroneEntity` (mode, alt, battery, bombs, hp, signal, home, stick, drop, lean …), `StationEntity` |
| `src/sim/drone/drone.ts` | the `drone` kind: `launchDrone`, the body, damage, `bringDown`, back in the kit (`backInKit`) or E to pick up, `pilotOf`, `droneEvent` |
| `src/sim/drone/flight.ts` | `stepDrone`: launch, fly, home, land, idle, fall, wreck; the link each tick; `groundUnder` |
| `src/sim/drone/fly.ts` | the "fly" seat control (the stick, the facing, the wheel, the drop, the kit's key) |
| `src/sim/drone/link.ts`, `sky.ts` | the radio link (`wallsBetween`, `linkOf`); seeing down from the sky (`skyClear`, `canopiesOf`, `roofOver`) |
| `src/sim/drone/spot.ts`, `drop.ts` | spotting (`spotStep`, `droneSees`, `viewReach`); the clamp (`dropStep`, `dropArc`) |
| `src/sim/drone/station.ts` | the `drone-station` kind: the table, launching from it, `dock`, charging, restocking |
| `src/sim/bot-drone.ts` | `droneThreat`, `droneIntent` (bots.ts `think` calls them when no soldier is in sight) |
| `src/sim/content/drones.ts` | `QUAD` (`DRONES`), the kit, `drone-he`, the `drone` resistance profile |
| `src/client/systems/drone-view.ts`, `effects-drone.ts` | the pilot's view (camera, eye, feed post values, `feedOf`), the effects |
| `src/client/renderers/drone.ts`, `drone-station.ts` | the drone (airframe, grenades, lights, shadow, the pilot's controller), the station |
| `src/client/air-aim.ts`, `src/ui/air-lock.ts` | the player's aim taking a drone overhead, its ring |
| `src/ui/drone-feed.ts`, `drone-feed-model.ts`, `drone-hints.ts`, `css/drone.css` | the feed's HUD, its model, the hint line |
| `src/client/looks/drone/`, `looks/drone-looks.ts` | models, the kit's look and icon, `DRONE_LOOKS` |
| `src/audio/drone-loops.ts`, `synth-drone.ts` | the rotors' loop, the one-shots |

Framework changes: `SeatDef.remote` and `SeatControl` "fly" (sim/seats/); `leaveSeat` "lost"; `EntityKindDef.footprint`
(the emplacement's tripod and the station's table walked round, `Sim.bodiesNear`); `DeployAction.sky`, and `pilot` is
read (deploy.ts seats the owner); the bounce motion's `predict` for an impact-fuzed projectile (its `incoming`); a
round rising into a band off the floor meets it from below (`shot-line.ts bandEntry`); a blast reaches a banded body by
its 3D distance; `Camera.follow` / `eye` / `sky`, `Visibility.update(…, sky)`, the fog's and the roof layer's sky;
`PostParams.feed*`; `BodyKind` "drone"; the `drone` event. The golden master is unchanged (no drone or station in the
frozen maps).

Tests: `sim-drone` (launch, the remote seat, piloting, handing back, landing and pickup, the station, battery, the
link through walls, determinism), `sim-drone-spot` (the cone, roofs, crowns, smoke, a weak link; drops, `incoming`, the
blast and the kill), `sim-drone-shot` (rounds up at it and under it, brought down, the wreck, blasts, the bots,
determinism). Shot scenario `drone` (`DRONE_ONLY=launch,kit,outside,spot,shot,reach`).

## Not done

- The feed post's GPU cost was not measured (the user asked to stop GPU measurements); it is a branch in the composite
  pass, off when not flying.
- A bot flying a drone (the brief's optional scout); rotor wash stirring smoke clouds (their puffs are the effects'
  particles, not pushed by anything yet); grass (the maps have none).
- A drone's own radar blip for its team; the drone at night is not limited by the dark-sight rule (its camera's gain).
