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
| `pack.ts` | walking as a pack: each unit's own line across the lane, its weave and pace, room from friends, the squad's pace |
| `routes.ts` | a lane's other ways (side streets, alleys, squares), found as it is laid |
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
- **Other ways.** As a lane is laid it finds up to 3 other ways from its start to its end (`routes`): the shortest
  through a tile at least 9 m off its line, mid-way, no longer than 1.3 times the lane's own; a way into a dead end
  and back, or one mostly within 2 tiles of the lane's or another kept way, is thrown out. A way is kept as corners
  that see each other. Half the squads sent under Attack take one (the gameplay dice; a whole squad the same one) and
  walk it corner to corner, straight where the line is clear, else on the corner's flow field. Hold or Fall back puts
  them back on the lane's own way from its point nearest. On Old Town each lane gets 2 or 3: the side courtyards, the
  centre square, the two cross streets and the four alleys between the roads.
- **Pathing.** Each leg is walked downhill on the flow field of the point it heads for: one field per lane point
  (and per rally spot), shared by every unit of both sides. Where the field's way is no longer than the straight line,
  the unit walks straight. A field costs 4 to 14 ms to make on a 208 × 120 map; the cache keeps 96 per map.
- **A pack, not a file.** Each unit draws its place as it comes out (gameplay dice): a line up to 2.4 m either side of
  the lane's, a pace of 0.92 to 1.08, and the phase of a slow 0.7 m weave about its line. The field's way is bent
  toward that line, away from friends nearer than 1.1 m, and its heading (its own, not the way a wall slid it) turns a quarter of the way each tick; one
  2.5 m ahead of its squad's middle slows to 0.75, one behind hurries to 1.12. Within 8 m of the goal it draws in
  from its line. A squad comes out in rings, each unit up to 0.4 m off its ring's place.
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
| town: three lanes, both sides refilled to 200 | 394 | 26 | 2.9 ms | 4.8 ms | 15.6 ms |
| brawl: both sides 30 m apart in the open | 290 | 88 | 2.6 ms | 6.4 ms | 15.6 ms |

## Not yet

(Possession — a unit on foot taken by its player as a soldier and given back — is the mode's: sim/basewar/possess.ts.)

- Transports, real vehicle hulls (the pickup gunner is a large
  circle with an M2), recon drones marking targets, gunships, anti-air units. Recon drones fly and only `aa` targets
  them, so today nothing can hit them.
- Map props (barrels, palms) are not walked round; walls, soldiers, other units and solid boxes are.
- No renderer: the commander client draws units.
