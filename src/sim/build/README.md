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
| `works.ts`, `work-*.ts` | `WORKS` and its mechanics: `light`, `supply`, `shelter` |
| `tiles.ts` | a tile building's tiles, an object's roof — through the sim's one tile-change path |
| `power.ts` | does a building have the power it needs |
| `../bot-buildings.ts` | bots path round buildings, and shoot one that shoots them |
| `../perception/viewer.ts` | the eye of a thing that watches by itself (below) |
| `../content/buildings/` | the definitions, a file a batch |
| `../../client/looks/buildings/`, `../../client/systems/build/` | the looks, the renderer's parts, the build menu and the ghost |

## Adding an object building (a turret, a tent, a dish)

1. **Its definition** in your batch's file under `sim/content/buildings/` (one line for the batch in its `index.ts`):
   `geometry: { kind: "object", length, width, height }` — its box on the floor; `open: true` for one bodies walk into,
   `roof: true` to cover its tiles —, `hp`, `profile` (`structure`, `canvas`, or your own in the batch's `profiles`),
   `buildTime`, `dismantle`, `cap`, `price`, `turns` (4, or 16 for something aimed), `spacing`, `ground`, `works`.
2. **Its look** in your batch's file under `client/looks/buildings/`: a `BuildingLook` by the same id — the models of
   its stages, its wreck's, its shadow — and its icon for the build menu. Models are built from the 64 materials
   there are.
3. **At most one new mechanic**: a member of `WorkDef` (`types.ts`), a module `work-<kind>.ts` implementing
   `WorkBehaviour` (its state's `init`, `step`, and whichever of `use`/`usable`, `struck`, `worn`/`mend`,
   `built`/`ended` it needs), and one line in `works.ts`. If it is seen or heard, a drawer of the same kind in
   `client/systems/build/` (one line in its registry). Nothing else changes: placement, the ghost, the menu,
   construction, damage, wrecks, repair, caps and the bots' paths are the system's.

A work that fights (a sentry) gets its eye from the perception service — never its own rule:

```ts
const eye: Viewer = { x, y, z: 1.2, facing: e.angle + state.yaw, arc: work.arc, range: work.range, owner: e.owner, team: e.team, thermal: state.thermal };
for (const foe of viewerFoes(ctx, eye, scratch)) { … }   // or viewerSees(ctx, eye, soldier), viewerSeesPoint(ctx, eye, x, y, z)
```

and deals its blows through `applyDamage` with `byId: e.id`: the bots it hurts then shoot back at it.

## Adding a tile building (sandbags, a wall, a gate)

1. **Its definition**: `geometry: { kind: "tile", length, width, height, wall }` — whole tiles, turned by quarters
   (`turns: 4`), usually `spacing: 0` so pieces join. Its tiles are solid from the site's first moment and rise with
   it (`tiles.ts`); taken down or wrecked they are floor again. Everything that reads the height grid follows: bodies,
   rounds, sight, blasts, smoke, light, shadow, the fog of war, the bots' paths.
2. **What batch 1 left for the batch that ships walls**: tiles that take blows — give the material hit points
   (`MATERIALS`) and bring the building down when one of its tiles breaks (`damageTile` → `wreck`); a line of pieces
   laid by dragging (a client gesture over `planSpot`); and their look as a site (the tiles themselves are the
   level's own materials).

## Rules a batch must keep

- A site is a building from its first moment; half built is half its hit points; it blocks as much as is built.
- A friend's fire does nothing without friendly fire. A wrecked building leaves a ruin, which is rubble, not cover.
- Defence needs counterplay: what watches is blinded by what blinds a player (`Viewer`), what needs power says so
  (`power: { needs: true }`), and everything can be destroyed.
- `state.ts`, `events.ts`, `command.ts` are append-only; a new entity field is classed in `field-groups.ts`.
