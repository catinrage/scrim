# World & 3D Entities Reference

Import `world` and `Entity` from `"scrim"`. All coordinates are in **metres** (`+x` east, `+y` south, `+z` up); tiles are `1 m × 1 m` integer cells.

```ts
import { world, type CustomEntitySpec } from "scrim";
```

---

## `world` Methods

### Generic Scriptable 3D Entities

| Method | Signature | Description |
| --- | --- | --- |
| `world.spawnEntity(spec)` | `(spec: CustomEntitySpec) => Entity \| null` | Spawns a generic 3D entity rendered in WebGL2 (flags, beacons, crates, orbs, pillars, pads, or custom 3D SDF models from `data/models.json`). |
| `world.entity(id)` | `(id: number) => Entity \| null` | Fetches any world entity by numeric ID (`null` if gone). |
| `world.entities(kind?)` | `(kind?: string) => Entity[]` | Lists all entities in the world, optionally filtered by `kind` (e.g. `"custom"`, `"pickup"`, `"vehicle"`, `"door"`, `"building"`, `"projectile"`). |
| `world.entitiesByTag(tag)` | `(tag: string) => Entity[]` | Lists all script-spawned `"custom"` entities whose `tag === tag`. |
| `world.near(x, y, r, kind?)` | `(x: number, y: number, r: number, kind?: string) => Entity[]` | Entities within `r` metres of `(x, y)`, **nearest first**. |

#### `CustomEntitySpec` Fields

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `x`, `y` | `number` | *Required* | World position in metres. |
| `z` | `number?` | `0` | Elevation above floor in metres. |
| `angle` | `number?` | `0` | Facing yaw in radians. |
| `shape` | `string?` | `"orb"` | Built-in 3D shape (`"flag"`, `"beacon"`, `"crate"`, `"orb"`, `"pillar"`, `"pad"`, `"bomb"`) **or** a registered custom 3D SDF model ID. |
| `tag` | `string?` | `""` | Script tag for querying via `world.entitiesByTag(tag)` and identifying `entityInteract` events. |
| `label` | `string?` | `""` | Objective label shown in Surface HUD objective chips & radar (leave `""` for non-objective props like loot crates). |
| `color` | `string?` | `"#f3b63a"` | Hex tint colour (`"#rrggbb"`). |
| `state` | `string?` | `""` | Public status badge string (e.g. `"home"`, `"carried"`, `"open"`, `"SHIELDED"`, `"740 HP"`). |
| `team` | `number?` | `-1` | Owning team index (`-1` neutral). |
| `owner` | `number?` | `-1` | Owning soldier ID (`-1` none). |
| `radius` | `number?` | `0.5` | Visual/footprint radius in metres. |
| `height` | `number?` | `1.0` | Visual height in metres. |
| `solid` | `boolean?` | `false` | If `true`, blocks movement collision. |
| `interactable` | `boolean?` | `false` | If `true`, players within `interactRadius` can press/hold `E` to trigger `entityInteract`. |
| `prompt` | `string?` | `""` | Action prompt displayed in HUD (e.g. `"Plant Bomb (A)"`). |
| `interactRadius` | `number?` | `2.0` | Maximum reach distance in metres for `E` interaction. |
| `interactTime` | `number?` | `0` | Hold duration in seconds (`0` = instant tap; `> 0` = channeled progress ring). |
| `lightRadius` | `number?` | `0` | Dynamic 3D point-light radius in metres (`0` = unlit). |
| `lightIntensity` | `number?` | `0.8` | Dynamic point-light brightness (`0..2`). |
| `everywhere` | `boolean?` | `false` | If `true`, replicated map-wide regardless of fog of war (ideal for bomb sites, flags, beacons, HQs). |

### Map Data, Spawns & Zones

| Method | Signature | Description |
| --- | --- | --- |
| `world.map()` | `() => MapInfo` | Returns `{ id, name, width, height, spawns, zones, regions, placements }`. |
| `world.findDmSpawn(playerId)` | `(playerId: number) => SpawnPoint \| null` | Picks a safe random walkable Deathmatch spawn away from enemy sight and reach (`{ x, y, angle }`). |
| `world.findTeamSpawn(playerId, joining?)` | `(playerId: number, joining?: boolean) => SpawnPoint \| null` | Picks the next available team spawn point (`{ x, y, angle }`). |
| `world.zone(id, shape)` | `(id: string, shape: ZoneShape) => boolean` | Creates or moves a named trigger zone (`"script:<id>"`) firing `afterZoneEnter` / `afterZoneLeave`. `ZoneShape`: `{ x, y, r? }` (disc) or `{ x, y, w, h, angle? }` (oriented box). |
| `world.unzone(id)` | `(id: string) => boolean` | Removes a script trigger zone. |

#### `MapInfo`, `MapRegion` & `MapPlacement`

```ts
interface MapRegion {
  readonly kind: string;   // e.g. "site", "buy-zone", "flag-base"
  readonly name: string;   // e.g. "A", "B"
  readonly team: number;   // spawn group or -1
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly w: number;
  readonly h: number;
  readonly radius: number; // > 0 for disc, 0 for box
}

interface MapPlacement {
  readonly kind: string;   // e.g. "hq", "pad", "extraction", "safe", "loot", "guard-post", "lane"
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly params: Readonly<Record<string, string | number | boolean>>;
}
```

### Raycasting, Pathfinding & Dynamic Tiles

| Method | Signature | Description |
| --- | --- | --- |
| `world.raycast(from, to)` | `(from: { x, y, z? }, to: { x, y, z? }) => RayHit \| null` | Casts a 3D ray against walls/terrain. Returns `{ x, y, z, distance, tileX, tileY, normal: { x, y, z } }` or `null` if clear. |
| `world.lineOfSight(ax, ay, bx, by)` | `(ax, ay, bx, by: number) => boolean` | Eye-height visibility check blocked by both walls **and** smoke clouds. |
| `world.findPath(from, to, maxNodes?)` | `(from: Vec, to: Vec, maxNodes?: number) => Vec[] \| null` | Bounded A* pathfinder (default `maxNodes = 2048`). Returns tile-centre waypoints (excluding start) or `null` if unreachable. |
| `world.isWalkable(x, y)` | `(x: number, y: number) => boolean` | `true` if terrain at `(x, y)` is walkable (ignores dynamic bodies). |
| `world.tile(x, y)` | `(x: number, y: number) => TileInfo \| null` | Reads cell info: `{ x, y, solid: "floor" \| "low" \| "wall" \| "tall", height, floor, wall, flags, hp, walkable }`. |
| `world.setTile(x, y, edit)` | `(x: number, y: number, edit: TileEdit) => boolean` | Dynamically modifies terrain (`solid`, `height`, `floor`, `wall`, `flags`, `hp`), automatically replicating and invalidating navmesh. Refuses occupied solids or owned buildings. |

### Spawning World Objects & Explosions

| Method | Signature | Description |
| --- | --- | --- |
| `world.blast(x, y, radius, damage, owner?)` | `(x, y, radius, damage, owner?: number) => boolean` | Triggers a real occluded radial explosion (`radius <= 12` m, `damage <= 5000`) with armour, shockwave, noise, and VFX. |
| `world.spawnItem(item, x, y)` | `(item: string, x: number, y: number) => number` | Drops a loose pickup item at `(x, y)`. Returns entity ID or `-1`. |
| `world.spawnVehicle(def, x, y, angle?)` | `(def: string, x: number, y: number, angle?: number) => number` | Spawns a drivable vehicle (`"pickup"`, `"humvee"`, `"quad"`). Returns entity ID or `-1`. |
| `world.spawnProjectile(def, x, y, options?)` | `(def: string, x: number, y: number, options?: ProjectileOptions) => number \| null` | Launches projectile `def` (`options`: `{ owner?, item?, z?, vx?, vy?, vz?, fuse? }`). Passes through `beforeProjectileLaunch`. |
| `world.spawnBuilding(def, x, y, options)` | `(def: string, x: number, y: number, options: { owner: number; turn?: number }) => number \| null` | Places a construction site (`def` from building registry) via normal placement checks and `beforeBuildAttempt`. |
| `world.place(kind, x, y, angle?, params?)` | `(kind: string, x: number, y: number, angle?: number, params?: Record<string, Json>) => boolean` | Spawns a map fixture (`"mg"`, `"mortar"`, `"drone-station"`, `"switch"`, `"door"`, `"safe"`). |

---

## `Entity` Class

### Read-Only Properties

| Property | Type | Description |
| --- | --- | --- |
| `id` | `number` | Unique entity ID. |
| `exists` | `boolean` | `true` while still present in the world. |
| `kind` | `string` | Entity kind (`"custom"`, `"pickup"`, `"vehicle"`, `"door"`, `"building"`, `"projectile"`, `"smoke"`, …). |
| `x`, `y`, `position` | `number` / `Vec` | World coordinates in metres. |
| `owner` | `number` | Owning soldier ID (`-1` if none). |
| `team` | `number` | Owning team index (`-1` if neutral). |
| `def` | `string` | Item/vehicle/building definition ID, or `""`. |
| `state` | `string` | Public state string (custom entities & objectives). |
| `tag` | `string` | Script tag on `"custom"` entities. |
| `label` | `string` | Display label on `"custom"` entities. |
| `color` | `string` | Hex colour on `"custom"` entities. |
| `shape` | `string` | Shape or 3D SDF model ID on `"custom"` entities. |
| `carrier` | `number` | Soldier ID currently carrying this entity (`-1` if unattached). |
| `interactable` | `boolean` | Whether `E` interaction is currently enabled. |
| `prompt` | `string` | Active `E` prompt text. |
| `data` | `{ get(key), set(key, val) }` | Per-entity script JSON store (use `show(key, "presence")` to replicate to observers). |

### Mutator Methods

| Method | Signature | Description |
| --- | --- | --- |
| `moveTo(x, y)` | `(x: number, y: number) => boolean` | Moves the entity to `(x, y)`. |
| `remove()` | `() => boolean` | Deletes the entity from the world. |
| `attachTo(playerId, slot?)` | `(playerId: number, slot?: "back" \| "hand" \| "head" \| "overhead") => boolean` | Attaches a `"custom"` entity to a living player (auto-detaches onto the ground if the carrier dies). |
| `detach(x?, y?)` | `(x?: number, y?: number) => boolean` | Detaches from carrier, optionally placing at `(x, y)`. |
| `setState(state)` | `(state: string) => boolean` | Updates the entity's public state string. |
| `setLabel(label)` | `(label: string) => boolean` | Updates the HUD/objective label. |
| `setColor(hex)` | `(hex: string) => boolean` | Updates hex tint colour (`"#rrggbb"`). |
| `setShape(shape)` | `(shape: string) => boolean` | Changes 3D shape or custom SDF model ID dynamically. |
| `setInteract(opts)` | `(opts: { interactable?: boolean; prompt?: string; radius?: number; time?: number }) => boolean` | Updates `E` interaction availability, prompt, reach radius, or channel hold time. |
| `setLight(radius, intensity?)` | `(radius: number, intensity?: number) => boolean` | Updates or disables (`radius <= 0`) the entity's dynamic point light. |
| `setEverywhere(on)` | `(on: boolean) => boolean` | Toggles map-wide fog-of-war-bypassing objective visibility. |
