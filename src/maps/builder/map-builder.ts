/**
 * The map builder: a map authored as data by code (the seed of the map
 * editor). It keeps the map in layers —
 *
 *  - tiles: per tile a solid class (floor / low / wall / tall: the height),
 *    a floor material (of open ground, or a solid's roof), a wall material
 *    (a solid's faces) and flag bits (covered, rubble, cracks, trim);
 *  - markers at tile centres: spawns, bot waypoints, training dummies;
 *  - placements anywhere: props, typed entity placements (vehicles,
 *    emplacements, the drone station, items), lookouts;
 *  - the road graph —
 *
 * and writes the same `MapDef` the parser reads (encode.ts: the tile layer
 * as ASCII rows with a legend it allocates, the rest as the def's lists).
 * Operations are plain tile rectangles and points; composite shapes
 * (roads, buildings, walls with gates, rocks, scattering) live in
 * structures.ts and nature.ts. Deterministic: randomness only from `rng(salt)`.
 */
import { Rng } from "../../core/rng";
import type { EntityPlacement, RoadKind, RoadNode, RoadEdge, RoadGraph } from "../../sim/map-placements";
import { FLOOR, SOLID, SOLID_BY_NAME, TILE_FLAG, WALL, type FloorName, type Lookout, type Marker, type PropSpec, type SolidName, type WallName } from "../../sim/map-types";
import type { Team } from "../../sim/types";

/** A rectangle of tiles: x0, y0 inclusive, x1, y1 exclusive (as `Lookout`). */
export interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A rectangle from its corner and size. */
export const rect = (x: number, y: number, w: number, h: number): Rect => ({ x0: x, y0: y, x1: x + w, y1: y + h });

/** Flags a floor may carry. */
export interface FloorOpts {
  readonly covered?: boolean;
  readonly rubble?: boolean;
  readonly cracks?: boolean;
}

/** A solid's look: faces, roof, parapet trim; `covered` roofs its top too (a pillar inside an arcade). */
export interface SolidOpts {
  readonly wall?: WallName;
  readonly roof?: FloorName;
  readonly trim?: boolean;
  readonly covered?: boolean;
  readonly cracks?: boolean;
}

export class MapBuilder {
  readonly solid: Uint8Array;
  readonly floor: Uint8Array;
  readonly wall: Uint8Array;
  readonly flags: Uint8Array;
  /** 1 where a road (its band or shoulder) was laid: what natural shapes and scattering keep off. */
  readonly roadTiles: Uint8Array;
  /** Spawn, waypoint and dummy markers by tile index. */
  readonly markers = new Map<number, Marker>();
  readonly props: PropSpec[] = [];
  readonly entities: EntityPlacement[] = [];
  readonly lookouts: Lookout[] = [];
  private readonly roadNodes: RoadNode[] = [];
  private readonly roadEdges: RoadEdge[] = [];

  constructor(
    readonly w: number,
    readonly h: number,
    readonly seed: number,
    fill: FloorName = "sand",
  ) {
    const n = w * h;
    this.solid = new Uint8Array(n);
    this.floor = new Uint8Array(n).fill(FLOOR[fill]);
    this.wall = new Uint8Array(n);
    this.flags = new Uint8Array(n);
    this.roadTiles = new Uint8Array(n);
  }

  /** A generator for one feature: the map's seed mixed with a salt, so features never shift each other's dice. */
  rng(salt: number): Rng {
    return new Rng((Math.imul(this.seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(salt | 0, 0xc2b2ae35)) >>> 0);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  index(x: number, y: number): number {
    return y * this.w + x;
  }

  /** Visit every tile of a rectangle (clipped to the map). */
  each(r: Rect, fn: (x: number, y: number, i: number) => void): void {
    const x0 = Math.max(0, Math.floor(r.x0));
    const y0 = Math.max(0, Math.floor(r.y0));
    const x1 = Math.min(this.w, Math.floor(r.x1));
    const y1 = Math.min(this.h, Math.floor(r.y1));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) fn(x, y, y * this.w + x);
  }

  // ------------------------------------------------------------ queries ---

  isSolid(x: number, y: number): boolean {
    return !this.inside(x, y) || this.solid[this.index(x, y)]! !== SOLID.Floor;
  }

  isOpen(x: number, y: number): boolean {
    return !this.isSolid(x, y);
  }

  isRoad(x: number, y: number): boolean {
    return this.inside(x, y) && this.roadTiles[this.index(x, y)] === 1;
  }

  /** Mark a rectangle as road (road() does it for its band and shoulders). */
  markRoad(r: Rect): this {
    this.each(r, (_x, _y, i) => (this.roadTiles[i] = 1));
    return this;
  }

  isCovered(x: number, y: number): boolean {
    return this.inside(x, y) && (this.flags[this.index(x, y)]! & TILE_FLAG.Covered) !== 0;
  }

  floorAt(x: number, y: number): FloorName {
    const id = this.inside(x, y) ? this.floor[this.index(x, y)]! : FLOOR.sand;
    return (Object.keys(FLOOR) as FloorName[]).find((k) => FLOOR[k] === id) ?? "sand";
  }

  // --------------------------------------------------------------- tiles ---

  /** Open floor of a material (clears any solid; flags as given, the rest cleared). */
  ground(r: Rect, material: FloorName, opts: FloorOpts = {}): this {
    const flags = floorFlags(opts);
    this.each(r, (_x, _y, i) => {
      this.solid[i] = SOLID.Floor;
      this.floor[i] = FLOOR[material];
      this.wall[i] = WALL.sandstone;
      this.flags[i] = flags;
    });
    return this;
  }

  /** Repaint the floor material of open tiles (solids and flags untouched). */
  paint(r: Rect, material: FloorName, where?: (x: number, y: number) => boolean): this {
    this.each(r, (x, y, i) => {
      if (this.solid[i] === SOLID.Floor && (!where || where(x, y))) this.floor[i] = FLOOR[material];
    });
    return this;
  }

  /** Solid tiles of a height class. */
  block(r: Rect, height: SolidName, opts: SolidOpts = {}): this {
    const kind = SOLID_BY_NAME[height];
    let flags = 0;
    if (opts.trim) flags |= TILE_FLAG.Trim;
    if (opts.covered) flags |= TILE_FLAG.Covered;
    if (opts.cracks) flags |= TILE_FLAG.Cracks;
    this.each(r, (_x, _y, i) => {
      this.solid[i] = kind;
      this.floor[i] = FLOOR[opts.roof ?? "paving"];
      this.wall[i] = WALL[opts.wall ?? "sandstone"];
      this.flags[i] = flags;
    });
    return this;
  }

  /** Set or clear a flag on every tile of a rectangle (open or solid). */
  flag(r: Rect, bit: number, on = true, where?: (x: number, y: number) => boolean): this {
    this.each(r, (x, y, i) => {
      if (where && !where(x, y)) return;
      this.flags[i] = on ? this.flags[i]! | bit : this.flags[i]! & ~bit;
    });
    return this;
  }

  /** Roof open floor over (covered: no sun, the camera still sees in). */
  cover(r: Rect, on = true): this {
    return this.flag(r, TILE_FLAG.Covered, on, (x, y) => this.isOpen(x, y));
  }

  /** A one-tile-thick ring of solids round a rectangle (its outermost tiles). */
  ring(r: Rect, height: SolidName, opts: SolidOpts = {}): this {
    this.block({ x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y0 + 1 }, height, opts);
    this.block({ x0: r.x0, y0: r.y1 - 1, x1: r.x1, y1: r.y1 }, height, opts);
    this.block({ x0: r.x0, y0: r.y0, x1: r.x0 + 1, y1: r.y1 }, height, opts);
    this.block({ x0: r.x1 - 1, y0: r.y0, x1: r.x1, y1: r.y1 }, height, opts);
    return this;
  }

  // ------------------------------------------------------------- markers ---

  /** A team spawn at a tile's centre (on the floor already laid there). */
  spawn(team: Team, x: number, y: number, angle?: number): this {
    return this.mark(x, y, { kind: "spawn", team, ...(angle === undefined ? {} : { angle }) });
  }

  /** A bot waypoint at a tile's centre. */
  waypoint(x: number, y: number): this {
    return this.mark(x, y, { kind: "waypoint" });
  }

  /** A training dummy at a tile's centre. */
  dummy(x: number, y: number, facing?: number): this {
    return this.mark(x, y, { kind: "dummy", ...(facing === undefined ? {} : { facing }) });
  }

  private mark(x: number, y: number, m: Marker): this {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (!this.inside(tx, ty)) throw new Error(`marker ${m.kind} at (${x}, ${y}) is off the map`);
    this.markers.set(this.index(tx, ty), m);
    return this;
  }

  // ---------------------------------------------------------- placements ---

  prop(prop: PropSpec["prop"], x: number, y: number, opts: Omit<PropSpec, "prop" | "x" | "y"> = {}): this {
    this.props.push({ prop, x, y, ...opts });
    return this;
  }

  entity(kind: string, x: number, y: number, angle: number, params?: EntityPlacement["params"]): this {
    this.entities.push({ kind, x, y, angle, ...(params ? { params } : {}) });
    return this;
  }

  /** Drop roof props (domes, vents) left on tiles that are no longer roofs (a passage cut under them). */
  pruneRoofProps(): this {
    for (let k = this.props.length - 1; k >= 0; k--) {
      const p = this.props[k]!;
      if ((p.prop === "dome" || p.prop === "vent") && !this.isSolid(Math.floor(p.x), Math.floor(p.y))) this.props.splice(k, 1);
    }
    return this;
  }

  lookout(r: Rect, reach: number): this {
    this.lookouts.push({ x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1, reach });
    return this;
  }

  // --------------------------------------------------------------- roads ---

  /** A road node by name (the same name gives the same node). */
  roadNode(name: string, x: number, y: number): number {
    const found = this.roadNodes.find((n) => n.name === name);
    if (found) {
      if (found.x !== x || found.y !== y) throw new Error(`road node "${name}" placed twice at different points`);
      return found.id;
    }
    const id = this.roadNodes.length + 1;
    this.roadNodes.push({ id, x, y, name });
    return id;
  }

  roadEdge(a: number, b: number, width: number, kind: RoadKind): this {
    this.roadEdges.push({ a, b, width, kind });
    return this;
  }

  node(name: string): RoadNode {
    const n = this.roadNodes.find((m) => m.name === name);
    if (!n) throw new Error(`no road node "${name}"`);
    return n;
  }

  get roads(): RoadGraph {
    return { nodes: [...this.roadNodes], edges: [...this.roadEdges] };
  }
}

function floorFlags(opts: FloorOpts): number {
  let flags = 0;
  if (opts.covered) flags |= TILE_FLAG.Covered;
  if (opts.rubble) flags |= TILE_FLAG.Rubble;
  if (opts.cracks) flags |= TILE_FLAG.Cracks;
  return flags;
}
