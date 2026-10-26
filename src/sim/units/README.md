# Units: the base-war mode's fighters

Light fighters that walk their side's lanes and fight on their own, hundreds at a time (the design:
[base-war mode](https://claude.ai/artifact/GMPcf7ZPzaECHLc95BtqG7), "Engine plan"). Not soldiers: no inventory, no
bot brain, no commands. A unit is an entity of the `unit` kind with one mount (its gun), a definition in `UNITS`
(`content/units.ts`), and a lane it walks.

## Where things are

| File | What |
| --- | --- |
| `types.ts` | `UnitDef`, the `unit` and `lane` records, the stances |
| `unit.ts` | the `unit` kind: its body, its tick, a blow landing on it, its end (`unitDown`, the mode's `onUnitDeath`) |
| `fight.ts` | looking for a target (priority tags, the stance's shift, only `aa` shoots `air`), turning the gun, firing it |
| `move.ts` | walking the lane point by point on flow fields, closing in, queueing at the goal, sliding round bodies and walls |
| `flow.ts` | flow fields: Dijkstra over the tiles to a goal tile, cached by map and goal, made again when the tiles change |
| `lane.ts` | the `lane` kind: a side's road, its rally point and stance; the goal its units walk to |
| `squad.ts` | what the mode calls: `spawnSquad`, `unitCount`, `unitsNear`, `bountyOf`, `squadOf` |
| `../events-units.ts` | `unitDown` (a unit's blows are the ordinary `shot`, `bullet`, `hit` with `targetKind` "unit", `heal`) |
| `../../../tools/units-bench.ts` | the bench: 400 units on a 208 × 120 m town, no rendering |

## How it works

- **Lanes.** The mode lays each side's lanes at setup (`spawnLane`: points from that side's base to the enemy's) and
  their flow fields are made then. A lane's **goal** is its end under Attack, its rally point under Hold, its start
  under Fall back. A unit walks the lane's points toward the goal (`wp`), forward or back; it is done with a point
  within 2.5 m of it or once it is nearer the next one, so a crowd flows past a point instead of circling it. At the
  goal it stands, and the ones behind queue behind it.
- **Pathing.** Each leg is walked downhill on the flow field of the point it heads for: one field per lane point
  (and per rally spot), shared by every unit of both sides. Where the field's way is no longer than the straight line,
  the unit walks straight. A field costs 4 to 14 ms to make on a 208 × 120 map; the cache keeps 96 per map.
- **Targets.** Every 8 ticks (staggered by id) a unit looks within its `sight` for an enemy soldier, unit or
  `building` with nothing solid between at chest height. The best is the first of its `priority` tags, then the nearest;
  Attack puts buildings first, Hold last. In range it stands and fires (on Fall back it fires as it walks); in sight
  and out of range it closes in.
- **Fire.** The gun is a `MountState` fired through `stepGun` (sim/build/sentry-gun.ts), as a sentry's: the item's
  spread, rate, reloads and rounds. The blows are credited to the unit's `owner` (the player whose building sent it)
  and name the unit as `mountId`/`byId`. Rounds of its own side pass through it (`EntityKindDef.friendsPass`), so a
  squad fires through its own ranks. A dry gun reloads at once; its reserve never runs out.
- **Damage.** Through `applyDamage`: the unit's profile resists, then the bonus of the blow's source item against
  its tags (the rocket trooper's RPG: 1.5 against `vehicle`). At 0 hp: `unitDown`, the mode's `onUnitDeath` (the
  bounty), and it leaves the world.
- **What a client knows.** All of a unit is presence (seen where it stands), except when it looks next and its heal
  pulse; all of a lane is public and known everywhere.

## Numbers (tools/units-bench.ts, cloud container)

| Scene | Units alive | Fighting | Tick mean | p99 | Budget |
| --- | --- | --- | --- | --- | --- |
| town: three lanes, both sides refilled to 200 | 395 | 32 | 1.8 ms | 5.8 ms | 15.6 ms |
| brawl: both sides 30 m apart in the open | 323 | 89 | 3.1 ms | 7.2 ms | 15.6 ms |

## Not yet

(Possession — a unit on foot taken by its player as a soldier and given back — is the mode's: sim/basewar/possess.ts.)

- Transports, real vehicle hulls (the pickup gunner is a large
  circle with an M2), recon drones marking targets, gunships, anti-air units. Recon drones fly and only `aa` targets
  them, so today nothing can hit them.
- Map props (barrels, palms) are not walked round; walls, soldiers, other units and solid boxes are.
- No renderer: the commander client draws units.
