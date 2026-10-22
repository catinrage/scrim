/** World coordinates are metres; tile coordinates are integer grid cells. Queries never mutate the world. */
import { N } from "./_natives";
import type { Vec } from "./types";
import type { RayPoint, RayHit, TileInfo, TileEdit, ProjectileOptions, BuildingOptions } from "./world-tools";
export const worldTools = {
  /** First map surface/post hit along a 2.5D segment (not soldiers or entity bodies). Max length 256 m. */
  raycast(from: RayPoint, to: RayPoint): RayHit | null { return JSON.parse(N.wQuery("raycast", JSON.stringify({from,to}))); },
  /** Bounded A* using current terrain; tile-centre waypoints exclude the start. Null: blocked/no route in budget. */
  findPath(from: Vec, to: Vec, maxNodes = 2048): Vec[] | null { return JSON.parse(N.wQuery("path", JSON.stringify({from,to,maxNodes}))); },
  /** Terrain walkability at a world position, excluding dynamic bodies. */
  isWalkable(x: number, y: number): boolean { return JSON.parse(N.wQuery("walkable", JSON.stringify({x,y}))); },
  tile(x: number, y: number): TileInfo | null { return JSON.parse(N.wQuery("tile", JSON.stringify({x,y}))); },
  /** Edits share tile replication, navigation invalidation and replay. Refuses occupied solids/owned building tiles. */
  setTile(x: number, y: number, edit: TileEdit): boolean { return JSON.parse(N.wDo("tile", JSON.stringify({x,y,edit}))); },
  /** Launch an existing projectile definition through beforeProjectileLaunch. Null on refusal. */
  spawnProjectile(def: string, x: number, y: number, options: ProjectileOptions = {}): number | null { return JSON.parse(N.wDo("projectile", JSON.stringify({def,x,y,...options}))); },
  /** Place a construction site, using normal placement checks and beforeBuildAttempt. It still needs construction. */
  spawnBuilding(def: string, x: number, y: number, options: BuildingOptions): number | null { return JSON.parse(N.wDo("building", JSON.stringify({def,x,y,...options}))); },
};
