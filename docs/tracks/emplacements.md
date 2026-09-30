# Emplacements — MG nests and the mortar pit

ROADMAP Phase 7, the first two lines, from the user's decision "emplacements first, then vehicles" (a mortar "operated
from a fixed mortar position", standing machine guns), with looks as a first-class requirement. Built on the seats and
mounts of [design/foundation.md](../design/foundation.md) §3.8: a generic framework the vehicles (Phase 8) and the
drone reuse — a Humvee's gunner seat is the same mount on a moving base.

## How they play

**E near one mans it, E again leaves.** The hint says so (`[E] Man the M2`, `[E] Man the mortar`; seated, `[E] Leave ·
[C] Duck`, `[1]–[2] shell`). Seated, the soldier's command drives the seat instead of its legs and hands: it stands
where the seat is — a body in the world, hit as any soldier is —, its own gun waits (drawn again as it leaves), and the
HUD's arms block shows the mounted gun: its name (a mortar's next shell), its belt or its shells, the box change as the
reload bar, its heat bar. Death and leaving the game empty the seat.

### The M2 nest

- A Browning M2 .50 on a tall tripod behind a sandbag ring, ±60° either side of where the nest faces, traversing at
  1.6 rad/s toward the aim (from its own pivot: the gunner stays behind the spade grips as it turns).
- 550 rounds a minute, 85 a body round (a centre hit kills outright, two body rounds do), 90 % of it through kevlar,
  180 m range; a 150-round belt, 300 spare, a 7 s box change (cover up, belt out, box on, cover slammed).
- It walks off the aim as a burst goes on (a learnable wander in its recoil pattern), its cone opening a little.
- Heat (P3c): 70 rounds of continuous fire (~7.5 s) lock it; it cools at 0.15/s and frees at 0.42 (~4 s). Bursts
  keep it cool; an unmanned gun cools too. The barrel glows orange as it heats and shimmers (a heat-haze blob);
  locking, it hisses steam.
- The gunner stands exposed over the 0.95 m bags (the one line rule: rounds chest to chest pass over them). Crouch
  ducks behind them — a round aimed at the ducked chest comes down into the bags —, and nothing fires while ducked.
- The camera widens a little (19 m tall) while manned.

### The mortar pit

- An M252 81 mm on its baseplate in a sandbagged pit, all round (1.2 rad/s), its crew kneeling by the tube behind the
  bags (a seat of stance "kneel": down all along, covered).
- A stack of twelve shells beside it (`ammo.magazine`), the number keys pick what the next one is — **1 HE, 2
  smoke** (`Command.slot` indexes the mount's ammunition types: a `toggle` event "ammo") —; one every 3 s, another stack
  fetched in 6 s (24 in reserve; the sandbox's infinite ammo keeps restocking). An ammo box's crate set down within
  reach fills the stack and the reserve again once they are a fifth short, spending a use as on a soldier (the M2's
  belts too: `sim/seats/restock.ts`, the crate's `stocks` "mounts").
- Fire: P4's `solve-high` launch at 84 m/s. Its steepest arc, 88°, comes down ~12 m off (the least range); its farthest
  ~178 m. Flights of 3.3–4.3 s (longer the nearer: the arc is steeper) — halved in the gadgets playtest (they were
  6.6–8.5 s): the arcs a 42 m/s shell flies under true gravity, flown twice as fast (`SHELL_PACE`: the speed ×2, the
  shell's gravity ×4 and drag ×2 — the very same paths, so the same rings, least range and dispersion). Each shell
  lands in a circle round the aim point
  that grows with the range — radius 1.2 m + 2.8 % of the range (~5.5 m at 150 m) —, a seeded point uniform over the
  disc (`ProjectileAction.dispersion`, `sim/items/dispersion.ts`: the same for bots).
- HE: 160 at the heart, nothing from 7.5 m (a grenade's 95 to 4.5 m), penetration 0.6, a bang heard far (deafening
  within 5 m, out by 30). Smoke: a cloud where it lands.
- `incoming` (P4) announces each shell 0.9 s before it lands (the same stretch of its fall as 1.8 s was), with where: **the classic falling whistle** plays there
  for anyone near (reach 48 m), sliding down and swelling over the eta.

**The targeting view.** Manning the pit pulls the camera well up (64 m tall, the camera raised with it so the world
keeps its perspective) and leans it far toward the aim (62 % of the way, up to 115 m), so a point 150 m off can be
picked with the mouse; the aim is on the floor. Over the world, a canvas draws the ground past the tube's reach dimmed,
its range rings (the most solid, the least dashed, labelled), the line to where the tube is laid with range ticks every
25 m, the circle its next shell lands in with the range and the flight time (red out of reach), the enemies the team
sees now (solid red diamonds) and where it last saw the others (hollow, fading over 30 s, with their age) — only what
the team knows (`state.sightings`: team sight, a teammate's view, a spotting flare; the drone later) — and the team's
shells in the air (a ring closing on where each lands, with its countdown). A panel at the top in the HUD's language
gives the range, the flight time and the spread, the shells as keycaps (the next one lit), and what the crew is doing
(laying, loading, ready, restocking, out of range, too close).
Its fog of war is the crew's own (the gadgets playtest: the view showed enemies nobody on the team saw — the eye's
48 m of sight all round, on a screen four times the play view): the local eye stays bound to what the crew sees in
play, its play screen as team sight judges it (`client/visibility.ts` `bound`, `client/systems/seats.ts` `boundEye`;
the GPU's fog darkens the rest the same way, `uEyeView`) — past it the world is fogged as in play, no enemy body, shot
or grenade of theirs is drawn, and the team's knowledge is the view's own marks. An M2 or a tube an unseen enemy
mans stays as it was last seen (where it pointed, its heat, brass and shells: `renderers/emplacement.ts`), and an
enemy drone's shadow and its pilot's controller keep to the eye's sight too.

### Bots

- **Manning** (`sim/bot-man.ts`): a bot out of a fight that passes within 14 m of a free nest of its side (or nobody's)
  goes to hold the line from it — 55 % of the time; walking on by, it forgets it for 20 s. A mortar pit within 30 m it
  mans when its team knows of enemies inside the tube's reach. It walks to the seat and presses E.
- **At an M2** (`sim/bot-operator.ts`): its target is an enemy it sees inside the arc, else one its team sees there
  (within 60 m, in sight of the gun). It reacts and aims with its difficulty's numbers and fires bursts of 5–11 once the
  gun bears; before the barrel locks it pauses to let it cool, ducking behind the bags meanwhile, and through a box
  change. It watches its sector with a slow sweep; it leaves when flanked (an enemy it sees or heard within 16 m outside
  the arc) or after 25 s with nothing to shoot at, and lets emplacements be for 30 s.
- **At a mortar**: it shells enemies its team sees or saw within 6 s, inside the tube's reach, with none of its friends
  within the blast and the dispersion round them; one shell once the tube is laid on the target (within 0.02 rad), the
  same dispersion as a player's. It leaves when an enemy it sees comes within 22 m, or after 25 s with nothing to shell.
- A 5 v 5 on Dust Valley for five minutes: 28 mannings, 56 M2 rounds and 36 shells fired, 10 of 36 deaths by them, no
  barrel locked; the sim costs 0.13 ms a tick with the ten bots.

### Where they are

Dust Valley's placements are real now: the task force's four bastion nests, its checkpoint nest and the two mortar
pits in its base; the raiders' two gate nests, their nests at the town's north-east corner and in the village, and the
mortar yard's pit — twelve in all (the builder's
`sandbagNest` and `mortarPit` put the bags down as tiles and the `mg` / `mortar` placement in the middle). A nest or
pit belongs to its placement's team (the bots man their own), but anyone may man any.

Dust Yard has none: an MG on its range and a mortar in its grenade yard were tried, but the bots of the classic 1 v 1
went and sat at them (Viper stops hunting the player), and the tests of the bots on Dust Yard and other tracks' range
stills would move. The golden master is untouched either way (its maps are frozen copies).

## The seat and mount framework (sim/seats/)

| Piece | What |
| --- | --- |
| `SeatDef` | `name`, `at` (where the soldier stands: in its first mount's frame — the pivot, turned with the gun — or the entity's with none), `control` ("aim"; "none" for a passenger), `mounts` (indexes: Fire works the first), `stance` ("stand": Crouch ducks and nothing fires; "kneel": down all along) |
| `MountDef` | `item` (an ordinary item: a hitscan or projectile Fire), `at` (the pivot in the entity's frame; `z` the muzzle's height), `arc` (half, round the entity's facing; π all round), `turn` (rad/s), `reach` (pivot to muzzle) |
| `CrewDef` | `seats` + `mounts`: what a definition gives (an `EmplacementDef` now, a `VehicleDef` later) |
| `CrewedEntity` | an entity with `seats` (soldier id per seat, -1 empty) and `mounts` (`MountState`: a `HandState` under the soldier's field names + its `item` instance, `yaw`, `aimDist`) |
| `EntityKindDef.crew(e)` | the kind's hook: its entity's `CrewDef`. The seats code works on any kind that has it |
| `Soldier.seat`, `seatIndex` | what it mans (-1 none) |
| `seat` event | taken or left (`reason`: took, left, moved, died, gone), where it stands |

The code: `seats.ts` (`crewOf`, `seatedIn`, `canSit`, `takeSeat`, `leaveSeat`, `moveSeat`, `placeInSeat`, `seatHeld`,
`seatWeapon`, `isMounted`), `mount.ts` (`newMount`, `pivotOf`, `seatSpot`, `aimInArc`, `traverse`, `mountWielder`),
`control.ts` (`stepSeated`: the actor stage of a seated soldier — stance, E, `Command.seat`, the aim punch, the control,
where it stands, what it carries; the "aim" control; `bears`), `emplacement.ts` (the `emplacement` kind: the control
phase — seats held by nobody empty, unmanned mounts run their cycle out, what is not firing cools —, its E, its
factory `placeEmplacement`, `emplacementFor`, `footprintOf`), `restock.ts` (the ammo box's crate filling the mounts:
`restockMounts`). `Sim.stepSoldier` hands a seated soldier to `stepSeated`;
`killSoldier` and `removeSoldier` leave the seat; `Sim.bodiesNear` walks soldiers round each footprint.

A mount fires through the soldier's own code: `useHeld` with a mount `Wielder` (its pivot, its yaw jolted by the
gunner's aim punch, its muzzle height and reach, `mountId` = the entity in every event, jitter seeded by the entity and
mount), `stepReload`, `recoverAccuracy`, `pullTrigger`'s heat. Nothing in the item code knows it is on a mount.

### Recipe: a vehicle's seats (Phase 8)

1. A `VehicleDef` extends `CrewDef` (seats and mounts beside its hull, drive, armour); the `vehicle` kind's `crew(e)`
   returns it and its record carries `seats` and `mounts` (`newMount` per mount, at its heading).
2. A Humvee's gunner: `{ name: "gunner", at: { x: 0, y: 0, z: 1.3 }, control: "aim", mounts: [0], stance: "stand" }`
   and `{ item: "m2", at: { x: -0.4, y: 0, z: 2.0 }, arc: Math.PI, turn: 2.5, reach: 1.4 }`: the aim control as is —
   `pivotOf` and `seatSpot` already follow `e.x`, `e.y`, `e.angle`, so the ring moves with the hull. Its exposure is
   its body standing in the ring (a seat's `z` lifting the body's band is the one new thing: the soldier's height band
   from `at.z`, for `bodiesAlong` and the line rule).
3. The driver: a new `SeatControl` "drive" (a `CONTROLS` entry beside "aim" in `control.ts`) writing throttle and steer
   into the vehicle's input fields; the vehicle integrates in `PHASE.Control`, then its seated soldiers are placed with
   `placeInSeat` (`stepSeated` already places them after the control).
4. Passengers: `control: "none"`. Seat switching: `Command.seat` (`moveSeat`) works as is; bind keys to the sampler's
   `takeSeat` latch.
5. Getting out: add an optional `exit` point to `SeatDef` (an emplacement's crew steps off where it stands; a vehicle's
   must step out of the hull) and use it in `leaveSeat`.
6. The drone's pilot: a remote seat (`at: "remote"`, the body staying where it stood) with a "fly" control.
7. Client: the renderer draws the mounts from `mountAt` (interpolated per mount under `mountKey`); the soldier system's
   `handsOnMount` puts a seated soldier's hands on the look's grips; `systems/seats.ts` sets the camera from the
   look's `view`; `ui/seat-hud.ts` the arms block and hints.

## Looks and sounds

- **Models** (the model atlas, at the soldiers' scale so the hands meet the grips; `client/looks/emplacements/`):
  the M2 — parkerised receiver and feed cover, riveted sides, rear sight, spade grips and butterfly trigger, charging
  handle (hauled back twice as a box change ends: anim `action`), perforated barrel support, a barrel that glows with
  heat (anim `heat`), carrying handle, slotted flash hider, the olive can and brass belt on the left (gone during a box
  change: anim `mag`) —; its tripod (a post, three splayed legs, pads) and spare cans; the brass under it in three
  layers (after 6, 45 and 140 rounds: the pile grows). The M252 — breech ball, silver cooling fins, olive tube, yoke
  clamp, blast attenuator and the dark bore — pitched to the solved arc for where it is laid (the arc tabulated once:
  `sim/projectiles/arc.ts` `arcTable`); the bipod under it where the tube passes over its yoke, with its sight; the
  baseplate with its spades; two open crates of finned shells (as many as the stack holds); the next shell in the
  loader's hand (HE olive with a yellow band, smoke pale grey).
- **The crew**: the gunner's hands on the spade grips (`RigInput.mount`); the loader kneels, its left hand on the
  tube, its right over the muzzle with the next shell — as a shell goes, away from the blast, down to the nearest shell
  in the crates, and back up with it over the cycle.
- **Effects**: the M2's long flash (its light fills the nest at night), bright tracers every fourth round, big brass
  dropping out under the receiver onto the pile, a heat haze over a hot barrel (`client/systems/effects-mounts.ts`,
  the renderer). The mortar's launch: a hot flash and its light, a thick puff of smoke blown up out of the tube, a
  ring of dust racing out round the baseplate, the camera kicked for its crew. The shell coming down: a streak of
  disturbed air behind it and its shadow gathering, darker and tighter, under it for the last 40 m. The impact: the HE
  blast, and a crater's own — earth thrown up in a fountain, a dust column, a second ring racing out, a wide scorch
  (`client/systems/effects-mortar.ts`).
- **Sounds**: the M2's heavy thud-thud (a `ShotVoice`: a slow crack, a big low body, a long punch, its bolt's knock),
  the belt change (the reload's low clicks and the feed cover slammed), the steam hiss as it locks; the mortar's clank
  of the fins down the tube and the THOOMP (`audio/synth-mortar.ts`, cue `mortar`), and the whistle (cue `whistle`, on
  `incoming`, from the shell's look: `ProjectileLook.incoming`).

## Where things are

| Path | What |
| --- | --- |
| `src/sim/seats/` | the framework (above) |
| `src/sim/content/emplacements.ts` | the M2 and the M252 (items tagged "mounted"), .50 BMG and the 81 mm shells, `mortar-he` / `mortar-smoke`, the nest and the pit (`EMPLACEMENTS`) |
| `src/sim/items/dispersion.ts` | `dispersionAt`, `dispersionOffset` |
| `src/sim/projectiles/arc.ts` | `arcRange`, `flightTime`, `arcTable`, `arcAt` |
| `src/sim/bot-man.ts`, `bot-operator.ts` | the bots (above) |
| `src/client/mounts.ts` | a mount this frame (`mountAt`, `mountNow`, `onGun`, `gunDir`, `mountArc`, `handsOnMount`, `loaderHand`, `aimedItem`, `eventMount`) |
| `src/client/renderers/emplacement.ts` | the renderer (and `renderers-emplacements.ts`, its list) |
| `src/client/looks/emplacements/` | models, item looks, icons, `EMPLACEMENT_LOOKS` (`looks/emplacement-looks.ts`) |
| `src/client/systems/seats.ts`, `effects-mortar.ts`, `effects-mounts.ts` | the camera, the mortar's effects, a mounted gun's muzzle and brass |
| `src/ui/seat-hud.ts`, `targeting.ts`, `targeting-model.ts`, `css/targeting.css` | the HUD while manned, the targeting view |
| `src/audio/synth-mortar.ts` | the thoomp and the whistle |

Tests: `sim-emplacements` (manning and leaving, the arc and traverse, the M2, heat, the gunner as a body, walking round
the gun, determinism), `sim-mortar` (the pit, range rings and the least range, flight times, dispersion, `incoming`, the
shells, the stack, the blast, determinism), `sim-bot-emplacements`, `renderers-emplacements`, `mortar-client` (the
cues, the arc table against the solve, the targeting model and what it shows of the team's knowledge). Shot scenario
`emplacements` (`EMPLACEMENTS_ONLY=mg,mortar,valley`): the gate nest manned at golden hour and at night, the mortar
yard's targeting view, a launch, a descent and an impact, and the valley's nests and pits.

## Playtest fixes

- Manning puts away what is in hand (`Soldier.putAway`): no throw arc or rings, no scope, no hip ring from a seat; a
  pulled pin goes back in (E works with the pin out; nothing thrown, nothing live dropped); the trigger held through
  fires nothing until let go; leaving raises the item again.
- What flies high stays in the picture (`client/altitude.ts`): drawn at its height up to half the camera's, then eased
  under three quarters of it with a soft haze, so a shell never vanishes at the top of its arc.
- Roofs (`sim/roofs.ts`): a shell over a covered tile bursts on the roof; the roof blocks its blast, push and most of
  its bang from those under it (unhurt, ears ringing, a small shake, dust sifting down); beside the roof it hurts
  those outside as ever. A smoke shell on a roof pours its cloud off the nearest open edge (within 6 m; deeper in, it
  is lost). The targeting view hatches roofs ("On a roof — it bursts up there"); bots shell nobody under a roof.

## Not done

- The illumination round: the area framework's floods reach 7 m round an area's centre, too little for a parachute
  flare's light; it wants an area of its own kind (or a wider flood) and a descending light.
- A gun shield on the M2 (it would stop rounds from the front at the gunner: a body box on the emplacement).
- Grenades (the bounce motion) still meet a roof's column as a wall above it: a drone's dropped grenade would need
  the roof as a floor from above.
- The drone spotting for the mortar (it will add `spotted`, which the targeting view and the bots read already).
