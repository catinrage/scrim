# Vehicles — the framework, the pickup and the Humvee (Phase 8, first two lines)

The user asked for vehicles with "a driver and gunner each (bots included)", "wrecks that burn", "several anti tank
weapons, also normal weapons could do some damage to vehicles, like in real life", and "instead of hardcoding vehicle
stuff, create a class for that, so we can add more vehicles later". A vehicle is one entity kind (`vehicle`) driven
entirely by its definition (`VehicleDef`, the VEHICLES registry): nothing in the code asks which vehicle it is. The
tank is next (it needs a tracked drive and a turret with two mounts: see the recipe).

## How it plays

- **Getting in.** `E` within 1.3 m of the hull takes the wheel if it is free, else the free seat whose door is
  nearest. `E` again gets out by that seat's door (another door if that one is blocked; boxed in, nobody gets out).
  `1`–`5` switch seats (a free one). The driver and passengers ride inside, hidden: no round, blade or blast finds them,
  nobody bumps into them, no name tag. The Humvee's gunner stands up through the roof ring, a body out in the open.
- **Driving.** `W` throttle, `S` brake then reverse, `A`/`D` steer, `Space` the handbrake (the rear lets go: a slide),
  `H` the horn. The camera rises a little and leads the way the vehicle goes. The HUD shows the vehicle, its speed and
  hull, the seats and who is in them: everyone aboard — driver, passengers, the gunner — sees the hull's health over
  their own (`ui/vehicle-hull.ts`, as the drone's feed shows its airframe: a bar, the share left, amber smoking, red
  burning with the word to get out); nobody outside is told it.
- **The gunner** (seat 2 of the Humvee) turns the M2 with the mouse all round (it holds its bearing as the hull turns
  under it), fires with the left click, `R` changes the belt; `Crouch` drops into the hull (no firing).
- **Collisions.** Walls and tall blocks stop a hull, low walls too (it cannot climb sandbags); it glances off at a
  shallow angle and keeps going. Props, emplacements and other hulls are pushed by mass (the lighter one gives). A
  crash above 1.5 m/s hurts the hull by its speed, and hurts those inside past 10–12 m/s. Soldiers are shoved aside at
  a crawl; faster, an enemy is run over (hurt by the speed; friends are shoved unhurt).
- **Damage.** Armour by facing (P2 profiles `armoured-car`, `soft-car`): small arms chip a Humvee (a 5.56 round ≈ 0.7 %
  of it, an AK ≈ 0.8 %), the .50 bites (≈ 8.5 % side, 4 % front); two RPG hits wreck a Humvee, one a pickup; an AT mine
  under it wrecks it at once (a mine beside its track does not go off). A pickup's thin sheet takes a 5.56 round at ≈ 4 %
  side-on. It smokes under half its hit points, burns under a quarter — and a burning hull burns down (≈ 5 s) and blows
  up. The explosion hurts all round and leaves a **wreck**: charred, burning with a column of black smoke leaning
  downwind for 40 s, then smouldering for 90 s, and staying as cover (it stops rounds and bodies, it burns those who
  touch it while on fire). Those inside take a share of any blast on the hull, heavy damage when it goes up, and can
  bail out (`E`) while it burns.
- **Cover.** A pickup's bonnet and bed are low (1.0 m, about a low wall), its cab full height; a Humvee is full height
  all along. A standing soldier's round crosses the bonnet or the bed; crouched behind them, a soldier is covered
  (the round coming down to his chest strikes the hull); the cab stops every round. Rockets, grenades and blasts meet
  each part at its own height; walking or driving into it, it is the whole box.
- **Bots.** A bot out of a fight near a vehicle of its side with its gun free goes to man the gun now and then (like an
  MG nest) and fights from it as from a nest; a friend at a gun with nobody driving gets a bot at the wheel, which
  drives from patrol point to patrol point along the bots' paths (≤ 8 m/s, slowing into turns, backing off when
  stuck). Bots bail out of a burning hull.
- **Sandbox.** F1 › Vehicles: Spawn pickup, Spawn Humvee, Spawn Quad (ahead of the player, where there is room),
  Remove vehicles.
  Dust Valley has real ones where its vehicle placements stood: the task force's motor pool (two Humvees, a pickup)
  and its checkpoint's Humvee, the raiders' technical in the town, civilian pickups in the village and the desert (the
  `car` and `tank` placements wait for their definitions).

## Key numbers

| | Pickup | Humvee | Quad |
|---|---|---|---|
| Hull (m), mass | 5.3 × 2.0 × 1.8, 2000 kg | 4.9 × 2.3 × 1.85, 4500 kg | 2.1 × 1.2 × 0.8–0.95, 380 kg |
| Top speed, reverse (m/s) | 19 (68 km/h), 6; 15.2 in sand | 16 (58 km/h), 5 | 16 (58 km/h), 5; 16 in sand (it slides there) |
| 0–13 m/s (firm ground) | 2.5 s | 3.6 s | 1.7 s |
| Wheelbase, full lock at 5 m/s | 3.1 m, 0.75 rad/s | 3.3 m | 1.24 m, 1.6 rad/s |
| Hit points, profile | 450, `soft-car` | 1000, `armoured-car` | 160, `soft-car` |
| Seats | driver, passenger | driver, gunner (M2), passenger, two rear | rider, pillion (its own weapon), both in the open |

Sim cost: ≈ 8 µs a tick per driven vehicle (a parked, empty one sleeps: nearly nothing).

## The quad

A small, quick four-wheeler (`QUAD`): its rider drives (no weapon); its **pillion** sits at a `"hands"` seat
(`sim/seats/hands-seat.ts`) and fights with its own hands as on foot — aiming anywhere, firing, reloading, switching
(the number keys are its weapons', not the seats'), throwing — less what the seat `barred` (nothing set down off the
saddle), predicted and lag-compensated as a soldier's own. Both sit out in the open (`inside` absent, the `"sit"`
stance: upright, Crouch does nothing): rounds and blasts find them, a crash throws them about (`occupants.open`). Its
hull is knee to waist high (`sections` 0.8 / 0.95 / 0.85): a crouched soldier behind it is covered, a standing one is
not. `WheeledDrive.ground` gives each drive a share of its top speed and grip, and an extra slide, by the floor's
surface: the pickup bogs down in the sand, the quad keeps its speed there and slides. Its riders are drawn astride
(`client/rides.ts`, `client/rig/ride.ts`): hands on the grips, which turn with the bars (`VehicleLook.bars`), the
rider leaning into a turn, the pillion's hips swivelling toward its aim; the body pops over loose ground
(`VehicleLook.bumps`, visual: the sim's hulls have no height). Its engine buzzes (`VehicleEngineVoice.rasp`), a starter
cranks as someone takes the bars (`VehicleLook.starter`). Bots take the pillion as a gun seat, a friend drives;
nobody to drive and nothing to shoot for 12 s, the pillion climbs off. Dust Valley has three
(`maps/dust-valley/quads.ts`). Stills: `bun tools/shot.ts quad <outDir>` (`QUAD_ONLY=look,ride,shoot,night,wreck`).

## The recipe for a new vehicle

1. **Its definition** in `sim/content/vehicles.ts` (a `VehicleDef`, added to `VEHICLE_DEFS`): its `hull` (length,
   width, height, ground clearance: its collision box and its band of heights; `sections`, its height nose to tail
   where a front or a rear is low — the pickup's bonnet and bed: a round crosses them, a crouched soldier behind
   them is covered, as by a low wall; `sim/world/steps.ts`), `mass`, its `drive` (a `DRIVES` kind:
   `wheeled` today — top speed, reverse, acceleration, braking, coasting, the handbrake, wheelbase, steering lock and
   rate, grip and drift), `hp`, its armour `profile` (a P2 `ResistanceProfile` by facing, in `VEHICLE_PROFILES`), its
   damage `states`, what happens to those inside (`occupants`), `crash`, its `explosion` (a blast payload), its
   `wreck`, its `seats` (where each sits, its control — `drive`, `aim`, `none` —, its mounts, its door, `inside` or not)
   and `mounts` (the emplacements' `MountDef`: an item, its pivot, arc and traverse). `placement` names the map
   placement kind that puts one down (`SPAWNERS` in `sim/placements.ts` already maps `car`, `pickup`, `humvee`, `tank`).
2. **A new drive** (the tank's tracks): a function in `sim/vehicles/drive.ts` stepping the hull from its throttle and
   steering, registered in `DRIVES` under a new `kind` — the rest (collisions, damage, seats) does not change.
3. **Its models** in `client/looks/vehicles/models-<id>.ts` (the model atlas, life size, `vehicle: true`: at most 64
   parts; a body model and a wheels model; parts with anim `turret` turn with its first mount, `steer`/`wheel` with its
   wheels, `light`/`brake` for its lamps; `livery` paint takes its team's colour), added to `VEHICLE_MODELS`.
4. **Its look** in `client/looks/vehicles/looks.ts` (a `VehicleLook`: models, wheel radius and contacts, liveries and
   civilian colours, springs, headlamp and tail lamps, exhaust, mounts, sun-shadow capsules, engine and horn voices,
   the driving camera, the E hint, how a round rings off it) and its HUD icon (`VEHICLE_ICONS`).
5. **Tests** in `tests/sim-vehicles*.test.ts` with `tests/vehicle-fixtures.ts` (the yard); a still with
   `bun tools/shot.ts vehicles <outDir>` (`VEHICLES_ONLY=look,drive,gunner,night,damage,pool`).

## Files

- Sim: `sim/vehicles/` — `types.ts` (VehicleDef, VehicleEntity, WreckEntity), `vehicle.ts` (the kind: boarding, the
  step, spawning), `drive.ts` (the bicycle model), `drive-control.ts` (the "drive" seat control), `collide.ts` (hulls
  against tiles, props, emplacements, hulls and soldiers), `harm.ts` (damage, states, burning, crashes, blowing up),
  `wreck.ts`; `sim/world/obb.ts` and `blockers.ts` (oriented boxes); `sim/projectiles/hull-posts.ts` (grenades off
  hulls); `sim/bot-vehicles.ts` (bots); content in `sim/content/vehicles.ts`.
- Client: `client/looks/vehicles/` (models, looks), `client/renderers/vehicle.ts` and `wreck.ts`,
  `client/systems/vehicle-view.ts` (camera, HUD, `__scrim.ext.vehicles`) and `vehicle-fx.ts` (dust, tyre marks, exhaust,
  smoke and fire, the explosion, the wreck), `client/rig/lift.ts` (a gunner standing up in the ring),
  `ui/vehicle-hud.ts`, `ui/vehicles-picker.ts`, `audio/vehicle-loops.ts` (engine by revs and gears, skids, horn) and
  `audio/synth-vehicles.ts` (a round off a hull, a crash, fire catching, the wreck going up).

## Left for later

- The tank (a tracked drive, a turret with a cannon and a coaxial MG) — the next line.
- Bots drive on the soldiers' paths (a road graph for vehicles would keep them off narrow alleys).
- The model atlas holds 64 materials and every slot is taken: the next track to add one must raise the cap
  (`render/model-atlas.ts` packs the material in 6 bits of the part code).
