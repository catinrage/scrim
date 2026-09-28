/**
 * Composite shapes for the map builder: roads (painted bands that join the
 * road graph), buildings (solid blocks with roof props, or hollow shells with
 * a covered floor, doors and rooms), walls with gates, colonnades and the
 * military pieces (sandbag nests, mortar pits, a helipad's H). All work on
 * tile rectangles; see map-builder.ts for the layers.
 */
import type { RoadKind } from "../../sim/map-placements";
import { TILE_FLAG, type FloorName, type SolidName, type WallName } from "../../sim/map-types";
import { rect, type MapBuilder, type Rect, type SolidOpts } from "./map-builder";

// --------------------------------------------------------------- roads ---

export interface RoadOpts {
  /** Drivable width (m): whole tiles, centred on the nodes' line. */
  readonly width: number;
  readonly floor: FloorName;
  readonly kind: RoadKind;
  /** Tiles either side painted as a shoulder (not in the drivable width). */
  readonly shoulder?: { readonly floor: FloorName; readonly width: number };
  /** Leave solids alone (a road drawn through a gate that is already open). Default: the band is cleared. */
  readonly keepSolids?: boolean;
  /** The drivable width the road graph records, when less than the band (a checkpoint's lane between barriers). */
  readonly lane?: number;
  /** Paint the dashed centre line (TILE_FLAG.Lane) from node to node (clearLanes() takes it off junctions). */
  readonly lanes?: boolean;
}

/**
 * A straight, axis-aligned road between two named nodes: the band of tiles
 * `width` wide centred on the line joining them, run on half a width past
 * each node (so junctions fill in), plus the edge in the road graph.
 */
export function road(b: MapBuilder, from: string, to: string, o: RoadOpts): Rect {
  const a = b.node(from);
  const c = b.node(to);
  const horizontal = Math.abs(a.y - c.y) < 1e-9;
  if (!horizontal && Math.abs(a.x - c.x) > 1e-9) throw new Error(`road ${from}–${to} is not axis-aligned`);
  const half = o.width / 2;
  const band = horizontal
    ? { x0: Math.round(Math.min(a.x, c.x) - half), x1: Math.round(Math.max(a.x, c.x) + half), y0: Math.round(a.y - half), y1: Math.round(a.y + half) }
    : { x0: Math.round(a.x - half), x1: Math.round(a.x + half), y0: Math.round(Math.min(a.y, c.y) - half), y1: Math.round(Math.max(a.y, c.y) + half) };
  // Laid over another road (a junction, the next stretch of a straight road): repaint it, keeping its marks.
  const lay = (r: Rect, floor: FloorName, overRoads: boolean) =>
    b.each(r, (x, y, i) => {
      const t = rect(x, y, 1, 1);
      if (o.keepSolids || (b.roadTiles[i] === 1 && b.isOpen(x, y))) {
        if (overRoads || b.roadTiles[i] !== 1) b.paint(t, floor);
      } else b.ground(t, floor);
    });
  if (o.shoulder) {
    const s = o.shoulder.width;
    const outer = horizontal ? { ...band, y0: band.y0 - s, y1: band.y1 + s } : { ...band, x0: band.x0 - s, x1: band.x1 + s };
    // A shoulder never paints over another road's surface.
    lay(outer, o.shoulder.floor, false);
    b.markRoad(outer);
  }
  lay(band, o.floor, true);
  b.markRoad(band);
  if (o.lanes) {
    // The rows either side of the middle (even widths), or the middle row (odd), between the nodes.
    const mid = horizontal ? a.y : a.x;
    const rows = o.width % 2 === 0 ? [Math.round(mid) - 1, Math.round(mid)] : [Math.floor(mid)];
    const from = Math.floor(Math.min(horizontal ? a.x : a.y, horizontal ? c.x : c.y));
    const to = Math.ceil(Math.max(horizontal ? a.x : a.y, horizontal ? c.x : c.y));
    for (const r of rows) b.flag(horizontal ? { x0: from, y0: r, x1: to, y1: r + 1 } : { x0: r, y0: from, x1: r + 1, y1: to }, TILE_FLAG.Lane);
  }
  b.roadEdge(a.id, c.id, o.lane ?? o.width, o.kind);
  return band;
}

/** Take the centre line off a junction: no Lane flag within `r` tiles of (x, y). */
export function clearLanes(b: MapBuilder, x: number, y: number, r: number): void {
  b.flag({ x0: Math.floor(x - r), y0: Math.floor(y - r), x1: Math.ceil(x + r), y1: Math.ceil(y + r) }, TILE_FLAG.Lane, false);
}

// ----------------------------------------------------------- buildings ---

/** A gap in a wall: tiles from (x, y) along the wall, `w` long (default 1). */
export interface Door {
  readonly x: number;
  readonly y: number;
  readonly w?: number;
}

export interface BuildingOpts extends SolidOpts {
  readonly height: SolidName;
  /** Walls one tile thick round a covered floor of this material, instead of a solid block. */
  readonly hollow?: FloorName;
  /** Openings in a hollow building's walls (open floor, roofed like the room). */
  readonly doors?: readonly Door[];
  /** Roof props at these tile centres (a solid building only): domes and vents. */
  readonly domes?: readonly (readonly [number, number])[];
  readonly vents?: readonly (readonly [number, number])[];
}

/** A building on a rectangle: a solid block with a roof, or a hollow shell (a room you walk into). */
export function building(b: MapBuilder, r: Rect, o: BuildingOpts): void {
  const solid: SolidOpts = { wall: o.wall, roof: o.roof, trim: o.trim ?? o.height === "tall", cracks: o.cracks };
  if (o.hollow) {
    b.ground(r, o.hollow, { covered: true });
    b.ring(r, o.height, solid);
    for (const d of o.doors ?? []) opening(b, r, d, o.hollow, true);
  } else {
    b.block(r, o.height, solid);
  }
  for (const [x, y] of o.domes ?? []) b.prop("dome", x + 0.5, y + 0.5);
  for (const [x, y] of o.vents ?? []) b.prop("vent", x + 0.5, y + 0.5);
}

/**
 * Open a door `d` in the walls of rectangle `r`: the run of `w` tiles from
 * (x, y) along whichever wall (x, y) lies on, made floor (covered or not).
 */
export function opening(b: MapBuilder, r: Rect, d: Door, floor: FloorName, covered: boolean): void {
  const w = d.w ?? 1;
  const inNorthOrSouth = (d.y === r.y0 || d.y === r.y1 - 1) && d.x > r.x0 && d.x < r.x1 - 1;
  b.ground(inNorthOrSouth ? rect(d.x, d.y, w, 1) : rect(d.x, d.y, 1, w), floor, { covered });
}

/** An inner wall of a hollow building from (x0, y0) to (x1, y1) (inclusive, axis-aligned), with door gaps. */
export function partition(b: MapBuilder, x0: number, y0: number, x1: number, y1: number, o: { height: SolidName; wall: WallName; doors?: readonly Door[]; floor: FloorName }): void {
  b.block({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1) + 1, y1: Math.max(y0, y1) + 1 }, o.height, { wall: o.wall });
  for (const d of o.doors ?? []) {
    const w = d.w ?? 1;
    b.ground(y0 === y1 ? rect(d.x, d.y, w, 1) : rect(d.x, d.y, 1, w), o.floor, { covered: true });
  }
}

// ---------------------------------------------------- walls with gates ---

export interface Gate {
  /** Which wall: north, south, west or east side of the rectangle. */
  readonly side: "n" | "s" | "w" | "e";
  /** First tile of the gap along that side (x for n / s, y for w / e). */
  readonly at: number;
  readonly width: number;
  /** The ground laid in the gateway (default: what was there before the wall). */
  readonly floor?: FloorName;
}

/** A wall round a rectangle (its outermost ring, `thickness` tiles) with gates cut through it. */
export function wallRing(b: MapBuilder, r: Rect, o: SolidOpts & { height: SolidName; thickness?: number; gates?: readonly Gate[] }): void {
  const t = o.thickness ?? 1;
  // What lay in each gateway before the wall (its floor, and its marks when it was open ground: a road's centre line).
  const under = new Map<number, { floor: FloorName; flags: number }>();
  for (const g of o.gates ?? []) gateTiles(r, g, t, (x, y) => under.set(b.index(x, y), { floor: g.floor ?? b.floorAt(x, y), flags: b.isOpen(x, y) ? b.flags[b.index(x, y)]! : 0 }));
  for (let k = 0; k < t; k++) b.ring({ x0: r.x0 + k, y0: r.y0 + k, x1: r.x1 - k, y1: r.y1 - k }, o.height, o);
  for (const [i, was] of under) {
    b.ground(rect(i % b.w, Math.floor(i / b.w), 1, 1), was.floor);
    b.flags[i] = was.flags;
  }
}

function gateTiles(r: Rect, g: Gate, t: number, fn: (x: number, y: number) => void): void {
  for (let k = 0; k < g.width; k++) {
    for (let d = 0; d < t; d++) {
      if (g.side === "n") fn(g.at + k, r.y0 + d);
      else if (g.side === "s") fn(g.at + k, r.y1 - 1 - d);
      else if (g.side === "w") fn(r.x0 + d, g.at + k);
      else fn(r.x1 - 1 - d, g.at + k);
    }
  }
}

/**
 * A colonnade: a covered walk on `r` with pillars (wall height) every
 * `every` tiles along the open edge `side`, the pillars roofed so the
 * arcade stays in shade.
 */
export function colonnade(b: MapBuilder, r: Rect, o: { floor: FloorName; side: "n" | "s" | "w" | "e"; every: number; wall?: WallName; first?: number }): void {
  b.ground(r, o.floor, { covered: true });
  const alongX = o.side === "n" || o.side === "s";
  const line = o.side === "n" ? r.y0 : o.side === "s" ? r.y1 - 1 : o.side === "w" ? r.x0 : r.x1 - 1;
  const from = alongX ? r.x0 : r.y0;
  const to = alongX ? r.x1 : r.y1;
  for (let k = from + (o.first ?? 0); k < to; k += o.every) {
    b.block(alongX ? rect(k, line, 1, 1) : rect(line, k, 1, 1), "wall", { wall: o.wall ?? "sandstone", covered: true });
  }
}

// ------------------------------------------------------------ military ---

/**
 * A sandbag nest: a U of low sandbags round a 3 × 3 floor, open toward the
 * back (`open`: the side you enter from), with an emplacement placed at its
 * centre facing out through the front.
 */
export function sandbagNest(b: MapBuilder, cx: number, cy: number, open: "n" | "s" | "w" | "e", kind: string, params?: Readonly<Record<string, string | number | boolean>>, angle?: number): void {
  const r = rect(cx - 2, cy - 2, 5, 5);
  const floor = b.floorAt(cx, cy);
  b.ground(r, floor);
  b.ring(r, "low", { wall: "sandbag" });
  const gap = open === "n" ? rect(cx - 1, cy - 2, 3, 1) : open === "s" ? rect(cx - 1, cy + 2, 3, 1) : open === "w" ? rect(cx - 2, cy - 1, 1, 3) : rect(cx + 2, cy - 1, 1, 3);
  b.ground(gap, floor);
  // The corners stay low but the ring reads round: the corner bags are dropped.
  for (const [x, y] of [[r.x0, r.y0], [r.x1 - 1, r.y0], [r.x0, r.y1 - 1], [r.x1 - 1, r.y1 - 1]] as const) b.ground(rect(x, y, 1, 1), floor);
  const facing = angle ?? { n: Math.PI / 2, s: -Math.PI / 2, w: 0, e: Math.PI }[open];
  b.entity(kind, cx + 0.5, cy + 0.5, facing, params);
}

/**
 * A mortar pit: a ring of low sandbags round a 5 × 5 floor with one way in,
 * the mortar in the middle (its arc is all round; `angle` is where it points
 * at rest).
 */
export function mortarPit(b: MapBuilder, cx: number, cy: number, entry: "n" | "s" | "w" | "e", angle: number, floor: FloorName, params?: Readonly<Record<string, string | number | boolean>>): void {
  const r = rect(cx - 3, cy - 3, 7, 7);
  b.ground(r, floor);
  b.ring(r, "low", { wall: "sandbag" });
  // Rounded corners: a ring, not a box.
  for (const [x, y] of [[r.x0, r.y0], [r.x1 - 1, r.y0], [r.x0, r.y1 - 1], [r.x1 - 1, r.y1 - 1]] as const) b.ground(rect(x, y, 1, 1), floor);
  for (const [x, y] of [[r.x0 + 1, r.y0 + 1], [r.x1 - 2, r.y0 + 1], [r.x0 + 1, r.y1 - 2], [r.x1 - 2, r.y1 - 2]] as const) b.block(rect(x, y, 1, 1), "low", { wall: "sandbag" });
  const gap = entry === "n" ? rect(cx - 1, r.y0, 3, 2) : entry === "s" ? rect(cx - 1, r.y1 - 2, 3, 2) : entry === "w" ? rect(r.x0, cy - 1, 2, 3) : rect(r.x1 - 2, cy - 1, 2, 3);
  b.ground(gap, floor);
  b.entity("mortar", cx + 0.5, cy + 0.5, angle, params);
}

/**
 * A helipad on a square pad (x, y: its top-left; size tiles, at least 9) of
 * `floor`: a yellow border painted round it (a bay) and a white H.
 */
export function helipad(b: MapBuilder, x: number, y: number, size: number, floor: FloorName): void {
  b.ground(rect(x, y, size, size), floor);
  b.flag(rect(x, y, size, size), TILE_FLAG.Bay);
  const m = Math.floor(size / 2);
  const legH = size - 4;
  b.flag(rect(x + m - 2, y + 2, 1, legH), TILE_FLAG.Paint);
  b.flag(rect(x + m + 2, y + 2, 1, legH), TILE_FLAG.Paint);
  b.flag(rect(x + m - 1, y + m, 3, 1), TILE_FLAG.Paint);
}

/** A painted parking bay: a yellow line round the rectangle (the vehicle placed in it comes later). */
export function parkingBay(b: MapBuilder, r: Rect): void {
  b.flag(r, TILE_FLAG.Bay, true, (x, y) => b.isOpen(x, y));
}
