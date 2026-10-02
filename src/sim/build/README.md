# Buildings — the system, and how to add one

What a builder's kit puts up (docs/plan/milestones/buildings.md). One entity kind, `building`, configured by a
`BuildingDef` in the `BUILDINGS` registry; what a building does once it stands is its `works`, each a mechanic of the
`WORKS` code registry. Code never names a building.

## Where things are

| File | What |
| --- | --- |
| `types.ts` | `BuildingDef`, its two geometries, the `WorkDef` union, the records, the shared numbers (`SITE`) |
| `building.ts` | the `building` kind: its body, its tick, E at it (`eWould`), its factory |
| `place.ts`, `geometry.ts` | where a plan stands (snapped to the grid), why it may not (`planRefusal`), laying the site |
| `kit.ts` | the builder's kit's Fire (the `build` action behaviour) |
| `labour.ts` | building, repairing and dismantling: the hands' channels and the crew's speed |
| `harm.ts`, `ruin.ts` | blows, a work's weak spot, the wreck and what it leaves |
| `works.ts`, `work-*.ts` | `WORKS` and its mechanics: `light`, `supply`, `shelter`, `sentry` |
| `sentry-types.ts`, `sentry-brain.ts`, `sentry-senses.ts`, `sentry-gun.ts` | a gun that thinks for itself: its definition, its brain, what it looks with, its gun in nobody's hands |
| `tiles.ts` | a tile building's tiles (owned: `../damage/owned-tiles.ts`), an object's roof — through the sim's one tile-change path |
| `power.ts` | does a building have the power it needs |
| `../bot-buildings.ts` | bots path round buildings, and shoot one that shoots them |
| `../perception/viewer.ts` | the eye of a thing that watches by itself (below) |
| `../content/buildings/` | the definitions, a file a batch |
| `../../client/looks/buildings/` | the looks: a `BuildingLook` a building (its models, its shadow, what it is made of), a file a batch |
| `../../client/renderers/building.ts`, `ruin.ts` | the building from site to whole, hurt; the ruin it leaves |
| `../../client/build/` | the renderer's parts: `WORK_DRAWERS` (how a work is seen), the canvas, the ghost, the plan's control, the aim at a head |
| `../../client/systems/build/` | the kit's plan, menu and ghost (`plan-system.ts`); blows, hits, break-ups, smoke and fire (`fx.ts`) |
| `../../ui/build-menu.ts`, `build-hints.ts` | the build menu (the UI kit's style) and the HUD's hint line |
| `../../audio/cues-build.ts`, `synth-build.ts`, `build-sounds.ts` | what buildings sound like, and the builders' hammering |

## Adding an object building (a turret, a tent, a dish)

1. **Its definition** in your batch's file under `sim/content/buildings/` (one line for the batch in its `index.ts`):
   `geometry: { kind: "object", length, width, height }` — its box on the floor; `open: true` for one bodies walk into,
   `roof: true` to cover its tiles —, `hp`, `profile` (`structure`, `canvas`, or your own in the batch's `profiles`),
   `buildTime`, `dismantle`, `cap`, `price`, `turns` (4, or 16 for something aimed), `spacing`, `ground`, `works`.
2. **Its look** in your batch's file under `client/looks/buildings/` (one line for the batch in its `index.ts`): a
   `BuildingLook` by the same id and its icon for the build menu. Its `model` is life size in the building's frame
   (x along its facing), flagged `vehicle`, its parts **written in the order it goes up** — a site shows the first
   of them, as many as are built; paint what should be its side's colour with the `livery` material. `site` is
   `siteModel(id, length, width)` (stakes and tape); `wreck` a heap of its parts, drawn charred (`char`) under
   flames (`flames`); `shadow` a few capsules; `surface` what it is made of (sparks, splinters, how it sounds).
   A model that needs a material of its own adds it (`client/looks/README.md`: the atlas holds thousands, and a
   model up to 256 parts). A tent adds `canvas` (the cloth is the `tent` shader's), a lamp `lamp` (where its head is).
3. **At most one new mechanic**: a member of `WorkDef` (`types.ts`), a module `work-<kind>.ts` implementing
   `WorkBehaviour` (its state's `init`, `step`, and whichever of `use`/`usable`, `struck`, `worn`/`mend`,
   `built`/`ended` it needs), and one line in `works.ts`. If it is seen, a drawer of the same kind in
   `client/build/` (`WorkDrawer`: `pose` what of the model it moves, `draw` its lights and glows, `plan` what a
   plan's ghost shows of its reach) and one line in `client/build/drawers.ts`; if it is heard, what its `building`
   events say in `audio/cues-build.ts`. Nothing else changes: placement, the ghost, the menu, construction,
   damage, wrecks, repair, caps, sounds of building and the bots' paths are the system's.

A work that fights gets its eye from the perception service — never its own rule:

```ts
const eye: Viewer = { x, y, z: 1.2, facing: e.angle, arc: work.mount.arc, range: sense.range, owner: e.owner, team: e.team, thermal };
for (const foe of viewerFoes(ctx, eye, scratch)) { … }   // or viewerSees(ctx, eye, soldier), viewerSeesPoint(ctx, eye, x, y, z)
```

and deals its blows through `applyDamage` with `byId: e.id`: the bots it hurts then shoot back at it.

## Adding a sentry (a gun that thinks for itself)

No new mechanic: a `sentry` work is data (`sentry-types.ts`).

1. **Its gun** is an ordinary mounted item (tagged `"mounted"`, in your batch's `items`: a hitscan gun, a stream, a
   launcher, a beam) on a `mount` — its pivot in the building's frame (`z`: its muzzle's height), half its arc, its
   traverse, its barrel's length. The building's record carries it as an emplacement carries its guns
   (`BuildingEntity.mounts`: it is a crewed thing with no seats), so an ammo box and a depot restock it, and it
   fires through the hand code every gun fires through, credited to its owner, its events and blows naming the
   building (`mountId`, `byId`). Keep a launcher's muzzle over or outside the building's box: a shell meets it.
2. **Its brain** is numbers: `sense` (what it looks with: SENSES, `sentry-senses.ts` — `eye`: the perception
   service's viewer over its arc; `radar`: what its team has spotted, that a tube may shell (`sim/seats/shelling.ts`,
   the pit crews' rule); `sky`: an enemy's projectiles and bodies in the air, made out from further than they are
   fired at; a new one is a member of `SenseDef`, its `find` and one line), `react`, `linger`, `laid`, `scan`,
   `rain`. A gun that is to shoot what flies has `flak` on its hitscan action: what a round does to a projectile is
   the projectile's own (`ProjectileDef.intercept`, `sim/projectiles/intercept.ts`).
3. **Its modules** (`modules`): what a wrench's Fire fits to it once it stands whole, in order, each a parameter
   (`mode`: its item's mode; `thermal`; `spot`: a lamp along its gun, read by the dark rule).
4. **Its look**: its `BuildingLook` with a `head` — what turns on the pivot is the gun's item look's model, life size
   and flagged `vehicle` (its anchors' `muzzle` in the mounts' units: ÷ `DRAW_SCALE.xy`); `client/build/draw-sentry.ts`
   draws it (`sentry-lights.ts`: its laser, its spotlight, its lamps); its flash, tracers and brass are its item
   look's. A tube (`head.arc`) is drawn at its arc's pitch on a `cradle`, its shells in their rack (`rounds`), its
   launch (`launch`) through `client/systems/effects-mortar.ts`; a shell whose look has a `warn` is marked on the
   ground where it will land (`client/systems/build/shell-warning.ts`). A gun laid up at what flies (`head.elevates`)
   pitches from its yoke to its aim point, a rotary one's barrels turn (`head.spins`); what it shoots out of the
   air is seen through `client/systems/build/intercept-fx.ts`. A gun whose magazine refills by itself (a coil's
   charge: `ammo.regen`) never runs dry; its charge is seen (`head.charge`) and heard (`head.hum`,
   `audio/build-loops.ts`), and a beam item with `stun` and `chain` is a bolt whose look's `elements.lightning`
   draws it (`client/systems/arcana/lightning.ts`).
5. It declares `power: { needs: true }` (held against nothing until a definition gives power: `power.ts`).

## Adding a tile building (sandbags, a wall, a gate)

1. **Its definition**: `geometry: { kind: "tile", length, width, height, wall }` — whole tiles, turned by quarters
   (`turns: 4`), usually `spacing: 0` so pieces join. Its tiles are its own (owned tiles, below): raised as it goes up
   (`tiles.ts`; a staked plan at progress 0 raises nothing), carrying its hit points and its armour profile, and the
   map's again — exactly what they were — when it is taken down or wrecked. Everything that reads the height grid
   follows: bodies, rounds, sight, blasts, smoke, light, shadow, the fog of war, the bots' paths.
2. **A line of it** (`line: n`): press, drag and let go lays up to `n` staked pieces in a straight run (`kit.ts`,
   `place.ts planLine`: each piece faces along the line), built one after another by whoever holds Fire on them
   (`labour.ts goOn`). `cut: true` lets anyone with a wrench take it down (wire).
3. **Its look**: its tiles are the level's own materials, lit, shadowed and fogged as walls are. A `BuildingLook`
   may dress them (`client/looks/buildings/types.ts`): `dress: "top"` lays `model` on the tiles' top, rising with them
   and laid as the last of the work (`variants`: others by where it stands; `damage`: as many of its parts as it is
   hurt; `ghost`: the plan's bulk); `dress: "frame"` stands `model` round the tile (`yaw`: turned from the building's
   frame). With neither, nothing but its `site` is drawn. `plate: true` — its steel clangs.
4. **What it does** is a work, as any building's (`works.ts`): batch 3's are `gate` (a tile lowered for its own side:
   `work-gate.ts` — the hooks `lowered`, `bars`, `passes`), `snare` (`work-snare.ts`: a status kept up on whoever is
   in its box, a dose as they push through; `hazard` for the bots' grid), `platform` (`work-platform.ts`: a deck
   reached by a held E, `Soldier.perch` and `Soldier.lift` — eyes, chest and muzzle that much higher: `stance.ts`)
   and `pad` (`work-pad.ts`: a jump to its owner's other end, by the jumps' room rule).

## Owned tiles — for whatever raises the map for a while

`sim/damage/owned-tiles.ts` is the one way to raise a tile that is not the map's own: a building's (`tiles.ts` here),
a timed effect's (a hedge that grows and withers). The owner is an entity, by its id.

```ts
raiseTile(ctx, owner.id, tx, ty, { height: 1.4, wall: "crate", hp: 80, profile: "structure" }); // null, or why not
raiseRefusal(ctx, owner.id, tx, ty); // "off" | "solid" | "owned" | "taken" | null — the same question, asked first
lowerTile(ctx, tx, ty);              // down, still the owner's (a gate open)
releaseTile(ctx, tx, ty);            // exactly what it was: the map's layers and the state's own record of it
releaseTiles(ctx, owner.id);         // all of them (an owner that leaves the world is swept up as the tick ends)
tilesOf(ctx, owner.id); ownerOf(ctx, tx, ty); setOwnedHp(ctx, tx, ty, hp);
```

- It is never raised through a living body, a dummy, a hull, a tripod, an object building's box, a door or a prop,
  nor on a solid or another owner's tile; its owner raising it again (higher) is asked nothing.
- It takes blows through `damageTile` — rounds that strike it, blasts with a `tiles` share — with the hit points and
  the armour profile it was raised with, and breaks by itself: it is what it was again, `tile` says `broke`.
- The owner's kind may have a say (`EntityKindDef.tiles`, a `TileOwner`): `counts` (a friend's blow does not) and
  `struck` (what it took, what is left; at 0 the tile is already the map's again).
- Everything that reads the grid follows each change with no rule of its own: bodies, lines, floods, the bots' A\*
  (a bot on a path plans again when a raised tile stands across it: `bot-buildings.ts tilesBlock`), light, shadow,
  the fog of war. The level's textures send one texel for a tile that rises within its solid class, the 5 × 5 patch
  of the distance field only when its class or its roof moves, and nothing for a change of its hit points (which
  no longer moves `map.version` either): the cost of a change is the same on Dust Valley as on a yard.

## Rules a batch must keep

- A site is a building from its first moment; half built is half its hit points; it blocks as much as is built.
- A friend's fire does nothing without friendly fire. A wrecked building leaves a ruin, which is rubble, not cover.
- Defence needs counterplay: what watches is blinded by what blinds a player (`Viewer`), what needs power says so
  (`power: { needs: true }`), and everything can be destroyed.
- `state.ts`, `events.ts`, `command.ts` are append-only; a new entity field is classed in `field-groups.ts`.
- A mechanic's module reads nothing of another module while it loads (the kind's modules lead back to each other:
  `works()`, `behaviours()` are filled on first use).
