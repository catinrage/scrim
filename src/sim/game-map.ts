/**
 * Runtime view of a parsed map: tile queries for collision, pathfinding,
 * hitscan, grenades and sound. Outside the map counts as a tall wall.
 *
 * Its tile layers are this sim's own (foundation §3.4 "Breakable tiles"):
 * copies of the parsed map's solid, height, floor, wall and flag layers, with the
 * tile changes in the state (`state.tiles`, sim/damage/tiles.ts) applied
 * over them. Every change bumps `version`, which a cache built from the tiles
 * checks (the audio's echo rooms); `tiles` is what the level textures build
 * from (render/level-textures.ts), rebuilt round a changed tile on its `tile`
 * event. The map's own walls are unbreakable; doors and what is built change tiles (sim/doors/, sim/build/).
 */
import type { BlockQuery, CircleObstacle } from "./collision";
import type { TileChange } from "./damage/types";
import { PROP_SURFACE, propPosts, type Post } from "./projectiles/posts";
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

/** A map's tile layers as a renderer builds its textures from them (render/level-textures.ts TileSource). */
export interface TileLayers {
  readonly w: number;
  readonly h: number;
  readonly solid: Uint8Array;
  readonly height: Float32Array;
  readonly floor: Uint8Array;
  readonly wall: Uint8Array;
  readonly flags: Uint8Array;
  readonly variant: Uint8Array;
}

export class GameMap implements BlockQuery, WalkGrid {
  readonly w: number;
  readonly h: number;
  /** Circles that block movement (props such as barrels, palms and the well). */
  readonly obstacles: readonly CircleObstacle[];
  /** The same props as upright cylinders, for grenades (sim/projectiles/posts.ts). */
  readonly posts: readonly Post[];
  /** The thin posts every line meets (palm trunks, floodlight poles: PROP_INFO.stem). */
  readonly stems: readonly LinePost[];
  /** Every solid upright prop the 2.5D line rule meets: `stems` plus finite-top props from `posts` (barrels, wells, racks, signs). */
  readonly linePosts: readonly LinePost[];
  /** The tiles now: the parsed layers with this sim's tile changes applied (the authored variant layer is shared). */
  readonly tiles: TileLayers;
  /** Bumped by every change of a tile's layers (`setTile`, `applyTiles`; not of its hit points alone): a cache built from the tiles rebuilds when it moves. */
  version = 0;
  private readonly solid: Uint8Array;
  private readonly height: Float32Array;
  private readonly wall: Uint8Array;
  private readonly flags: Uint8Array;

  constructor(readonly data: MapData) {
    this.w = data.w;
    this.h = data.h;
    this.solid = data.solid.slice();
    this.height = data.height.slice();
    this.wall = data.wall.slice();
    this.flags = data.flags.slice();
    this.tiles = { w: data.w, h: data.h, solid: this.solid, height: this.height, floor: data.floor.slice(), wall: this.wall, flags: this.flags, variant: data.variant };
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
    this.linePosts = [
      ...this.stems,
      ...this.posts.filter((p) => p.top < Infinity).map((p) => ({ x: p.x, y: p.y, radius: p.r, top: p.top, surface: p.surface })),
    ];
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h;
  }

  index(tx: number, ty: number): number {
    return ty * this.w + tx;
  }

  /** Put the parsed tiles back, then apply `changes` over them (a reset, a snapshot load). */
  applyTiles(changes: readonly TileChange[]): void {
    this.tiles.floor.set(this.data.floor);
    this.solid.set(this.data.solid);
    this.height.set(this.data.height);
    this.wall.set(this.data.wall);
    this.flags.set(this.data.flags);
    for (const c of changes) this.write(c);
    this.version++;
  }

  /**
   * One tile as a change leaves it (sim/damage/tiles.ts, which keeps the change in the state). True when its layers
   * moved: a change of its hit points alone leaves the map, and its `version`, as they were (defect E8).
   */
  setTile(c: TileChange): boolean {
    if (this.solid[c.i] === c.solid && this.height[c.i] === Math.fround(c.height) && this.wall[c.i] === c.wall && this.flags[c.i] === c.flags && (c.floor === undefined || this.tiles.floor[c.i] === c.floor)) return false;
    this.write(c);
    this.version++;
    return true;
  }

  /** Tile `i` as the map was parsed again (a change taken back: sim/damage/tiles.ts `resetTile`). True when its layers moved. */
  resetTile(i: number): boolean {
    const d = this.data;
    return this.setTile({ i, hp: 0, solid: d.solid[i]!, height: d.height[i]!, wall: d.wall[i]!, flags: d.flags[i]!, floor:d.floor[i]! });
  }

  private write(c: TileChange): void {
    if (c.floor !== undefined) this.tiles.floor[c.i] = c.floor;
    this.solid[c.i] = c.solid;
    this.height[c.i] = c.height;
    this.wall[c.i] = c.wall;
    this.flags[c.i] = c.flags;
  }

  /** Solid kind of a tile (outside = tall). */
  solidAt(tx: number, ty: number): number {
    return this.inBounds(tx, ty) ? this.solid[ty * this.w + tx]! : SOLID.Tall;
  }

  /** Wall material of a tile (map-types WALL; outside: sandstone). */
  wallAt(tx: number, ty: number): number {
    return this.inBounds(tx, ty) ? this.wall[ty * this.w + tx]! : WALL.sandstone;
  }

  /** TILE_FLAG bits of a tile (outside: none). */
  flagsAt(tx: number, ty: number): number {
    return this.inBounds(tx, ty) ? this.flags[ty * this.w + tx]! : 0;
  }

  isSolid(tx: number, ty: number): boolean {
    return this.solidAt(tx, ty) !== SOLID.Floor;
  }

  /** Tile height in metres (0 for floor, outside = tallest). */
  heightAt(tx: number, ty: number): number {
    return this.inBounds(tx, ty) ? this.height[ty * this.w + tx]! : SOLID_HEIGHT[SOLID.Tall]!;
  }

  /** Height of the ground at a world point (top of a solid, or 0). */
  groundAt(x: number, y: number): number {
    return this.heightAt(Math.floor(x), Math.floor(y));
  }

  isCovered(tx: number, ty: number): boolean {
    return this.inBounds(tx, ty) && (this.flags[ty * this.w + tx]! & TILE_FLAG.Covered) !== 0;
  }

  /** The floor material of a tile (map-types FLOOR's index; outside: -1). */
  floorAt(tx: number, ty: number): number {
    return this.inBounds(tx, ty) ? this.tiles.floor[ty * this.w + tx]! : -1;
  }

  /** Surface of the floor (or roof) of a tile. */
  floorSurface(tx: number, ty: number): Surface {
    if (!this.inBounds(tx, ty)) return "stone";
    return FLOOR_SURFACE[FLOOR_NAMES[this.tiles.floor[ty * this.w + tx]!] ?? "sand"];
  }

  /** Surface of a solid tile's faces. */
  wallSurface(tx: number, ty: number): Surface {
    if (!this.inBounds(tx, ty)) return "stone";
    return WALL_SURFACE[WALL_NAMES[this.wall[ty * this.w + tx]!] ?? "sandstone"];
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
