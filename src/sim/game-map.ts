/**
 * Runtime view of a parsed map: tile queries for collision, pathfinding,
 * hitscan, grenades and sound. Outside the map counts as a tall wall.
 */
import type { BlockQuery, CircleObstacle } from "./collision";
import { PROP_SURFACE, propPosts, type Post } from "./grenade-posts";
import type { LinePost } from "./hitscan";
import type { WalkGrid } from "./pathfinding";
import {
  FLOOR_SURFACE,
  PROP_INFO,
  SOLID,
  SOLID_HEIGHT,
  TILE_FLAG,
  WALL_SURFACE,
  type FloorName,
  type MapData,
  type Surface,
  type WallName,
  FLOOR,
  WALL,
} from "./map-types";

const FLOOR_NAMES = Object.keys(FLOOR) as FloorName[];
const WALL_NAMES = Object.keys(WALL) as WallName[];

export class GameMap implements BlockQuery, WalkGrid {
  readonly w: number;
  readonly h: number;
  /** Circles that block movement (props such as barrels, palms and the well). */
  readonly obstacles: readonly CircleObstacle[];
  /** The same props as upright cylinders, for grenades (sim/grenade-posts.ts). */
  readonly posts: readonly Post[];
  /** The thin posts every line meets (palm trunks, floodlight poles: PROP_INFO.stem; sim/hitscan.ts traceLine). */
  readonly stems: readonly LinePost[];

  constructor(readonly data: MapData) {
    this.w = data.w;
    this.h = data.h;
    this.obstacles = data.props
      .filter((p) => PROP_INFO[p.kind].block > 0)
      .map((p) => ({ x: p.x, y: p.y, r: PROP_INFO[p.kind].block * p.scale }));
    this.posts = propPosts(data);
    this.stems = data.props.flatMap((p) => {
      const stem = PROP_INFO[p.kind].stem;
      if (!stem) return [];
      const top = PROP_INFO[p.kind].top;
      return [{ x: p.x, y: p.y, radius: stem * p.scale, top: top === undefined ? Infinity : top * p.scale, surface: PROP_SURFACE[p.kind] ?? "wood" }];
    });
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h;
  }

  index(tx: number, ty: number): number {
    return ty * this.w + tx;
  }

  /** Solid kind of a tile (outside = tall). */
  solidAt(tx: number, ty: number): number {
    return this.inBounds(tx, ty) ? this.data.solid[ty * this.w + tx]! : SOLID.Tall;
  }

  isSolid(tx: number, ty: number): boolean {
    return this.solidAt(tx, ty) !== SOLID.Floor;
  }

  /** Tile height in metres (0 for floor, outside = tallest). */
  heightAt(tx: number, ty: number): number {
    return this.inBounds(tx, ty) ? this.data.height[ty * this.w + tx]! : SOLID_HEIGHT[SOLID.Tall]!;
  }

  /** Height of the ground at a world point (top of a solid, or 0). */
  groundAt(x: number, y: number): number {
    return this.heightAt(Math.floor(x), Math.floor(y));
  }

  isCovered(tx: number, ty: number): boolean {
    return this.inBounds(tx, ty) && (this.data.flags[ty * this.w + tx]! & TILE_FLAG.Covered) !== 0;
  }

  /** Surface of the floor (or roof) of a tile. */
  floorSurface(tx: number, ty: number): Surface {
    if (!this.inBounds(tx, ty)) return "stone";
    return FLOOR_SURFACE[FLOOR_NAMES[this.data.floor[ty * this.w + tx]!] ?? "sand"];
  }

  /** Surface of a solid tile's faces. */
  wallSurface(tx: number, ty: number): Surface {
    if (!this.inBounds(tx, ty)) return "stone";
    return WALL_SURFACE[WALL_NAMES[this.data.wall[ty * this.w + tx]!] ?? "sandstone"];
  }

  // BlockQuery (collision): every solid blocks bodies.
  isBlocked(tx: number, ty: number): boolean {
    return this.isSolid(tx, ty);
  }

  // WalkGrid (A*).
  isWalkable(tx: number, ty: number): boolean {
    return this.inBounds(tx, ty) && !this.isSolid(tx, ty);
  }
}
