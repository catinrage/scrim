# Buildings — a construction kit

> Part of the [Scrim plan](../README.md). Asked for by the owner on 2026-10-02: "make sure they are implemented well and
> are visually amazing". These are the buildings of Counter-Strike 2D's construction mode (turrets, walls, dispensers,
> teleporters), pushed further with what makes Scrim different: light, line of sight, sound and the 2.5D height rule.
> The specifications are the owner's, word for word in substance; the lead split them into batches and added the common
> rules. Effort: S is mostly content, M needs one new mechanic, L touches core systems.

## The shared building system (built once, by batch 1)

- **Placement:** pick a building from your kit and a ghost preview snaps to the tile grid, green or red the way the
  mine marker already turns red. The mouse wheel rotates it.
- **Construction:** you kneel and build, with the existing progress dial. A half-built building has half its health,
  and teammates can help build faster.
- **Health and repair:** buildings are entities with health and armour profiles, like vehicles: bullets chip them,
  explosives wreck them. A wrench repairs them.
- **Cost:** money per round where the mode has an economy, or a cap per player. The drone and ammo box already have a
  per-player limit (`maxOwned`).
- **Two kinds of geometry:**
  - *Object buildings* (turrets, tents) have a solid box footprint, like the MG nests.
  - *Tile buildings* (walls, sandbags) change the map's height grid. That gives everything for free: walls rise out of
    the floor in 3D, they cast shadows, block light and line of sight, and bullets, grenades and bot pathing all
    respect them. The cost is updating only the changed part of the map textures and pathing (defect E8; a tile change
    already uploads only its rectangle since the Heist doors).
- **Fair automated buildings:** anything that targets uses the same sight rules as a player (the perception service).
  Smoke, darkness, Nightveil and thermal all matter to a turret.

**Two balance rules, fixed early:**
- *Defense needs counterplay:* every defensive building has one, through sight (smoke and darkness blind turrets),
  power (Generators) or access (it can be destroyed from some side).
- *Building against fighting:* builders kneel and are exposed while they build, so fortifying costs something.

## Rules for every batch

- **Each building is complete:** a definition in the buildings registry (every number as data), its behaviour, its
  model while being built, standing, damaged and wrecked, its effects, its sounds, an icon in the build menu, a
  kill-feed entry where it can kill, and tests for the new mechanic. "Visually amazing" is the brief: a building must
  look built, lit and alive (a turret that tracks, a canvas that moves in the wind, a lamp that warms up), and its
  wreck must look like its wreck.
- **Where it lives:** `src/sim/build/` for the system, `src/sim/content/buildings/` (one file per batch, registered in
  its index with one line each) and `src/client/looks/buildings/`.
- **Where it shows:** the sandbox (a builder's kit in the Give picker; the sandbox may lift the caps), and any mode
  that sets the option to allow building; no existing mode changes its default.
- **Bots** path around buildings, and shoot what shoots them. They need not build.
- **Limits:** shader changes must pass `tests/shader-budget.test.ts`; the sim's maths is `smath`; `state.ts`,
  `events.ts`, `command.ts` are append-only; a new mechanic is a kind or a parameter, never a special case by id. The
  model atlas is at its 64-material limit: reuse materials and report what you could not do, until the atlas is
  widened (M4.7).
- **Screenshots:** up to two per building, each looked at once, by day and at night where it differs.

## Batch 1 — the system, and the first three (`track/build-system`)

*Done 2026-10-02* (the golden master unchanged; existing materials only). How a batch adds a building is in
`src/sim/build/README.md`: a `BuildingDef` in `src/sim/content/buildings/<batch>.ts` with one line in
`BUILDING_BATCHES`; a `BuildingLook` in `src/client/looks/buildings/<batch>.ts`; at most one mechanic as a `WorkDef`
member (`src/sim/build/work-<kind>.ts`, one line in `works.ts`), a `WorkDrawer` if it is seen, cues in
`src/audio/cues-build.ts`. The perception viewer: `Viewer {x, y, z, facing, arc, range, owner, team, thermal?,
night?}` with `viewerSees`, `viewerSeesPoint`, `viewerFoes`, `inArc`. The right mouse button with the kit in hand
opens the build menu. *Left:* lamp shadows come from walls and crates only, not from bodies or buildings (the
engine's light shadows read the tile grid); no radar marks or thermal look for buildings; a gamepad turns the plan
one way only; no build cue has been listened to; tiles that take blows and drag-laying went to batch 3.

- [x] The shared building system above, with the builder's kit and the build menu.
- [x] **Floodlight Tower** (S). A powerful light you aim, which casts real shadows. At night anyone in its beam is lit,
  so enemies there become visible to your team, and the dark-sight rule applies to your side in it as well. Shoot the
  lamp to kill it. *Built on:* shadow-casting cone lights, lamps, the night darkness rule.
- [x] **Supply Depot** (S). Refills ammo and grenades for nearby teammates every 10 s, and restocks turrets. *Built
  on:* the ammo box crate and its restock code (it already restocks MG nests and mortar pits).
- [x] **Med Tent** (S). A canvas tent that heals teammates inside at 5 HP/s and stops bleeding. Its roof hides them
  from above. *Built on:* the healing-over-time status and covered tiles.

## Batch 2 — guns that think for themselves (`track/build-sentries`; after batch 1)

*Done 2026-10-02* (the golden master unchanged). Sentry Turret: a 120° arc, sees 18 m, turns 2.2 rad/s, reacts in
0.55 s, bursts of 4 from a 160-round belt, 200 hp; the wrench fits the twin gun, the thermal optic and the spotlight,
in that order. Flame Sentry: 100°, 6 m, a 240-unit tank; rain takes up to 40 % of its reach. Spotter Mortar: shells
what its team has spotted at 6.5–62 m, one 110-damage shell every 5 s with a whistle and a ground ring 1.8 s ahead;
never near friends, under a roof or at the unspotted. Interceptor: within 8 m, bursts of six flak rounds; explosives
go off in the air, canisters are knocked down, drones take the rounds; satchels, flares and noise makers are not
interceptable. Tesla Coil: a bolt at the nearest enemy within 6 m (16 shock, a 1.2 s stun), three chain arcs of 4 m,
one bolt per 2.5 s; wet ground carries it to 10.5 m. Mechanics: the sentry brain and gun
(`src/sim/build/sentry-*.ts`, senses `eye`, `radar`, `sky`), `ProjectileDef.intercept` and `HitscanAction.flak`
(`src/sim/projectiles/intercept.ts`). Every sentry needs power, waived while no building gives it. *Left:* bots
neither run from the whistle nor hunt the mortar; the mortar never fires in a free-for-all (no shared sightings);
only the turret and the coil have a bot-shoots-back test; no cue was heard.

- [x] **Sentry Turret** (M). Covers a 120° arc, turns at a limited speed and fires short bursts at enemies it can see.
  A thin red aim laser shows where it's pointing. Its ammo runs out, so it needs a Supply Depot or an ammo box. Upgrade
  modules: a twin gun, a thermal optic (sees through smoke), a spotlight (sees at night). *Counter:* smoke, darkness,
  approaching from its blind side, or simply killing it. *Built on:* the MG nest (mount, arc, turn rate, heat, belt)
  and the bot logic that already mans nests. *New:* a built-in brain instead of a seated gunner.
- [x] **Flame Sentry** (S once the Sentry exists). A short-range flamethrower turret for doorways that leaves burning
  patches. Rain weakens it, and a smoke grenade puts its fires out. *Built on:* the flamethrower's stream, mounted on
  the Sentry.
- [x] **Spotter Mortar** (S/M). An automated mortar that shells whatever your team has spotted on the radar. Its
  whistle warns targets 1.8 s before impact. *Counter:* stay unspotted; smoke and darkness protect you. *Built on:* the
  mortar pit, team sightings, and the bot mortar logic that already never fires onto friends.
- [x] **Interceptor** (M). Shoots grenades, rockets and drones out of the air within 8 m, with tracer streams upward
  and mid-air bursts. It's the answer to grenade spam. *Built on:* projectiles already have flight positions, and
  drones can already be shot down. *New:* "projectile hit by a round" sets it off in mid-air.
- [x] **Tesla Coil** (M). Zaps the nearest enemy within 6 m and chains to others; arcs jump further on wet ground.
  *Built on:* the taser's shock damage and stun, the storm's lightning flash, the Stormcaller's chain arcs (Arcana).

## Batch 3 — walls and ground (`track/build-ground`; after batch 1)

*Done 2026-10-02* (the golden master unchanged; no scene shader changed: model data and 11 appended materials).
Owned tile changes (`src/sim/damage/owned-tiles.ts`; the owner is an entity id): `raiseTile(ctx, owner, tx, ty,
{ height, wall, hp, profile? })` returning null or the refusal, `raiseRefusal`, `lowerTile`, `releaseTile`,
`releaseTiles(ctx, owner)`, `ownerOf`, `ownedAt`, `tilesOf`, `tileTaken`, `setOwnedHp`; a dead owner's tiles are swept
every tick; `EntityKindDef.tiles` tells the owner of blows. The watchtower's fields are `Soldier.perch` and
`Soldier.lift`. Rules chosen: HE grenades damage built tiles; anyone may climb a tower; wire cuts its own side too;
pads are one-way. Laying or breaking a tile on Dust Valley costs 1.4–2 ms, never a stall. *Left:* a climber is drawn
level with where he stood, not on the ladder; sandbags placed singly in a column lie crosswise; no bot against a
tower was run; no cue was heard; the first blast of a page stalls one frame in the screenshot harness (it builds
programs on first use there; the desktop app builds them all before play).

- [x] **Sandbag Line** (L, unlocks the other tile buildings). Drag a line and build 0.95 m cover tile by tile. You can
  shoot over it and crouch behind it. *Built on:* tile heights and the tile-change layer. *New:* timed construction,
  and updating only the changed part of the map textures, line-of-sight data and pathing.
- [x] **Blast Wall** (S after Sandbags). A full 2.2 m concrete wall. It's slow to build and blocks bullets, sight and
  light. Explosives can break it, because tiles already have health.
- [x] **Team Gate** (M). A door in your wall that slides open for teammates only. When closed it blocks sight both
  ways, so enemies have to blow it open. *Built on:* the Heist doors and the solid-object blocking that vehicles and
  nests use. *New:* blocking that depends on team.
- [x] **Barbed Wire** (S). Whoever pushes through slows to a crawl and starts bleeding. Bullets and sight pass over
  it. *Built on:* an area type, like fire or gas, with the bleeding status and a speed penalty.
- [x] **Watchtower** (M), the most Scrim building on the list. A 1.2 m platform that raises your eyes to 2.8 m, above
  the 2.2 m walls, so you can see and shoot over them. The rule works both ways: everyone behind those walls can see
  and shoot you too. *Built on:* the 2.5D line rule. The Humvee gunner already stands raised (`Soldier.lift`), and
  lookout spots already let the camera reach further. *New:* a platform you climb onto.
- [x] **Teleporter Pads** (S/M). An entrance and an exit pad. Stand on one for 1 s and you appear at the other.
  Enemies can use them too if they find the entrance. *Built on:* the portal gun's transit and room checks.

## Batch 4 — eyes, ears, light and support (`track/build-support`; after batch 1)

- [ ] **Listening Post** (S/M). A dish that hears running footsteps and gunfire through walls within 30 m and shows
  them as sound rings on your team's radar. Silent enemies stay hidden. *Counter:* walk, use a suppressor, or shoot the
  dish. *Built on:* the hearing rules and sound pings.
- [ ] **Camera Post** (M). A wall camera with a 90° view. Whatever it sees is spotted for your team, and you can look
  through it from a panel. *Built on:* the drone's spotting and camera feed effect, and the portal windows' view of
  another place.
- [ ] **Smoke Stack** (S). A chimney that keeps a smoke cloud alive over a crossing while it stands. The wind still
  pushes the smoke. *Built on:* the smoke area; it just keeps renewing its lifetime.
- [ ] **Decoy Projector** (M). A hologram soldier that paces and fakes footsteps and gunshots. Bots shoot at it, and
  players see fake rings. *Built on:* the soldier rig drawn without a body, plus the Whisper Stone's decoy sounds
  (Arcana).
- [ ] **Respawn Beacon** (S/M). A forward spawn point, one per team, hidden from enemies until it's spotted.
  Destroying it is a big swing. *Built on:* the game mode's spawn hook.
- [ ] **Generator** (M). Powers turrets, lights, gates and the Smoke Stack within 15 m. Blow it up and everything
  nearby dies: at night, the floodlights go dark. *New:* a "powered" link to buildings within range, using the
  existing spatial lookup.

## Batch 5 — fantasy; pairs with Arcana (`track/build-fantasy`; after batch 1 and the Arcana items it names)

- [ ] **Rune Ward** (S). A glowing circle drawn on the ground. Enemies who step in are slowed and spotted for your
  team. *Built on:* the mine trigger plus the spotted status.
- [ ] **Sun Mirror** (M). A standing mirror that bounces the laser rifle's beam or the Sunlance around corners, or
  reflects light into a dark room. *New:* a beam reflection step, similar to how bullets continue through portals.
- [ ] **Bone Obelisk** (M). Enemies who die near it rise as skeleton guards for 20 s. *Built on:* the Bonecaller
  (Arcana).
