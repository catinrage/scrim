/**
 * Where an area is (the playtest round, ROADMAP Phase 0b: smoke stays out of
 * walls): an area fills the space it is in. From its centre it spreads as a
 * flood over the tiles round it — over open floor and low cover (a cloud:
 * smoke, gas), or over floor at its own level only (a pool: fire lies where
 * it runs) — through doorways and round corners, never through or over a
 * wall or a tall block (a tile WALL_TOP high or more) and never between two
 * blocks that touch at a corner; how far it gets is measured along the
 * flood (octile steps), so it thins out past a doorway rather than filling
 * the room beyond.
 *
 * What it floods is its `Flood`: a window of the map's tiles round its
 * centre tile, a row of bits per tile row (plain data in the state, rewritten
 * in place as the area drifts, spreads or the map changes). An area is where
 * its disc (sim/smoke.ts extent) and its flood meet: sight (sim/los.ts via
 * sim/smoke-carve.ts `denseSpans`), what it doses, and — the same bits, in
 * the frame — its look, the eye row and the veil.
 */
import type { HeightQuery } from "../hitscan";
import { SOLID, SOLID_HEIGHT } from "../map-types";
import type { BodyShape } from "../world/entity";
import { topAlong } from "../world/steps";

/**
 * The tiles an area fills: a window `w` × `h` of the map's tiles from
 * (x0, y0), `rows[j]` holding bit i for tile (x0 + i, y0 + j). `cx, cy` is
 * the tile it was flooded from, `reach` how far (m): what `refloodArea`
 * compares to know when to flood again.
 */
export interface Flood {
  x0: number;
  y0: number;
  w: number;
  h: number;
  rows: number[];
  cx: number;
  cy: number;
  reach: number;
}

/** Tiles at least this tall stop a cloud (walls and tall blocks; low cover it flows over). */
export const WALL_TOP = SOLID_HEIGHT[SOLID.Wall]!;
/** Solid OBB hulls & object buildings at least this tall stop a cloud (Humvee, Pickup cab, wrecks, Watchtower, tall structures). */
export const CLOUD_HULL_TOP = 1.5;
/** The widest window (tiles): a row's bits fit in 16 (the frame carries each row as one float). */
export const FLOOD_SIDE = 15;
/**
 * How far a flood reaches past an area's radius (m): its centre may sit
 * anywhere in its tile, and octile steps overshoot a little — enough that the
 * disc's rim tiles are its own in the open, not so much that it reaches far
 * round a wall's end.
 */
export const FLOOD_MARGIN = 0.75;

/** Octile step costs in fifths of a tile (straight 5, diagonal 7 ≈ 5√2). */
const STRAIGHT = 5;
const DIAGONAL = 7;
const HALF = (FLOOD_SIDE - 1) / 2;

/** An empty flood (filled by `floodFrom`). */
export const emptyFlood = (): Flood => ({ x0: 0, y0: 0, w: 0, h: 0, rows: [], cx: 0, cy: 0, reach: 0 });

/** How far a flood of an area of full radius `radius` reaches (m): to the next quarter metre (a creeping pool floods again only now and then). */
export const floodReach = (radius: number): number => Math.ceil((radius * 1.08 + FLOOD_MARGIN) * 4) / 4;

// Scratch for one flood at a time (the sim is single-threaded): cost per window cell, and Dial's buckets.
const COST = new Int32Array(FLOOD_SIDE * FLOOD_SIDE);
const OPEN = new Uint8Array(FLOOD_SIDE * FLOOD_SIDE);
const BUCKETS: number[][] = [];

/** Pre-projected solid OBB blocker passed from sim/world/blockers.ts (`floodBoxesNear`). */
export interface FloodBox {
  readonly x: number;
  readonly y: number;
  readonly c: number;
  readonly s: number;
  readonly hl: number;
  readonly hw: number;
  readonly shape: BodyShape;
}

/**
 * Flood from (x, y) over `map` as far as `reach` m (into `out`, rewritten in
 * place): a pool (`ground` its level) over floor at that level only, a cloud
 * over anything lower than WALL_TOP. When `boxes` are given, solid OBB hulls
 * and solid object buildings also block tiles they cover (all solid boxes for
 * pools; hulls at least CLOUD_HULL_TOP tall for clouds). Deterministic: the
 * same map, boxes, point and reach give the same bits.
 */
export function floodFrom(
  map: HeightQuery,
  x: number,
  y: number,
  reach: number,
  pool: boolean,
  ground: number,
  out: Flood = emptyFlood(),
  boxes?: readonly FloodBox[],
): Flood {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const half = Math.min(HALF, Math.ceil(reach));
  const side = half * 2 + 1;
  const x0 = cx - half;
  const y0 = cy - half;
  const limit = Math.floor(reach * STRAIGHT);
  const boxCount = boxes ? boxes.length : 0;
  const passable = (tx: number, ty: number): boolean => {
    if (map.inBounds && !map.inBounds(tx, ty)) return false;
    const h = map.heightAt(tx, ty);
    if (pool ? h !== ground : h >= WALL_TOP) return false;
    if (boxCount > 0) {
      const px = tx + 0.5;
      const py = ty + 0.5;
      for (let k = 0; k < boxCount; k++) {
        const b = boxes![k]!;
        const dx = px - b.x;
        const dy = py - b.y;
        const u = dx * b.c + dy * b.s;
        if (Math.abs(u) > b.hl) continue;
        const v = -dx * b.s + dy * b.c;
        if (Math.abs(v) > b.hw) continue;
        const top = topAlong(b.shape, u);
        if (pool ? top > ground : top >= CLOUD_HULL_TOP) return false;
      }
    }
    return true;
  };
  for (let i = 0; i < side * side; i++) {
    COST[i] = -1;
    OPEN[i] = passable(x0 + (i % side), y0 + Math.floor(i / side)) ? 1 : 0;
  }
  for (const b of BUCKETS) if (b) b.length = 0;
  const start = half * side + half;
  // The centre's own tile is always its own (a cloud drifting along a wall never leaves its ground: sim/areas/drift.ts).
  COST[start] = 0;
  (BUCKETS[0] ??= []).push(start);
  for (let c = 0; c <= limit; c++) {
    const bucket = BUCKETS[c];
    if (!bucket) continue;
    for (let k = 0; k < bucket.length; k++) {
      const i = bucket[k]!;
      if (COST[i] !== c) continue;
      const ix = i % side;
      const iy = (i - ix) / side;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = ix + dx;
          const ny = iy + dy;
          if (nx < 0 || ny < 0 || nx >= side || ny >= side) continue;
          const n = ny * side + nx;
          if (!OPEN[n]) continue;
          // Never between two blocks that touch at a corner.
          if (dx !== 0 && dy !== 0 && (!OPEN[iy * side + nx] || !OPEN[ny * side + ix])) continue;
          const cost = c + (dx !== 0 && dy !== 0 ? DIAGONAL : STRAIGHT);
          if (cost > limit || (COST[n]! >= 0 && COST[n]! <= cost)) continue;
          COST[n] = cost;
          (BUCKETS[cost] ??= []).push(n);
        }
      }
    }
  }
  out.x0 = x0;
  out.y0 = y0;
  out.w = side;
  out.h = side;
  out.rows.length = side;
  for (let j = 0; j < side; j++) {
    let bits = 0;
    for (let i = 0; i < side; i++) if (COST[j * side + i]! >= 0) bits |= 1 << i;
    out.rows[j] = bits;
  }
  out.cx = cx;
  out.cy = cy;
  out.reach = reach;
  return out;
}

/** The flood fills tile (tx, ty). */
export function floodHas(f: Readonly<Flood>, tx: number, ty: number): boolean {
  const i = tx - f.x0;
  const j = ty - f.y0;
  if (i < 0 || j < 0 || i >= f.w || j >= f.h) return false;
  return ((f.rows[j]! >> i) & 1) === 1;
}

/** The flood fills the tile under (x, y); a cloud with no flood (one made by hand in a test) is everywhere. */
export function floodsPoint(f: Readonly<Flood> | undefined, x: number, y: number): boolean {
  return f === undefined || floodHas(f, Math.floor(x), Math.floor(y));
}

/** Starts and ends (m along the ray) of the stretches `floodGaps` found outside the flood (reused; read them before the next call). */
export const GAP_START: number[] = [];
export const GAP_END: number[] = [];

/**
 * Where the ray from (ox, oy) along the unit direction (ux, uy), over
 * [from, to], runs through tiles the flood does not fill: stretches in
 * GAP_START / GAP_END, in order; how many. It walks the tiles the ray
 * crosses (a DDA, the eye row's own: render/glsl/occlusion.ts).
 */
export function floodGaps(f: Readonly<Flood>, ox: number, oy: number, ux: number, uy: number, from: number, to: number): number {
  let n = 0;
  if (to <= from) return 0;
  const px = ox + ux * from;
  const py = oy + uy * from;
  let tx = Math.floor(px);
  let ty = Math.floor(py);
  const sx = ux > 0 ? 1 : -1;
  const sy = uy > 0 ? 1 : -1;
  const ax = Math.abs(ux);
  const ay = Math.abs(uy);
  const dX = ax > 1e-7 ? 1 / ax : 1e9;
  const dY = ay > 1e-7 ? 1 / ay : 1e9;
  let mx = ax > 1e-7 ? (ux > 0 ? tx + 1 - px : px - tx) * dX : 1e9;
  let my = ay > 1e-7 ? (uy > 0 ? ty + 1 - py : py - ty) * dY : 1e9;
  let s = from;
  for (let guard = 0; guard < 64; guard++) {
    const exit = Math.min(from + Math.min(mx, my), to);
    if (!floodHas(f, tx, ty)) {
      if (n > 0 && GAP_END[n - 1] === s) GAP_END[n - 1] = exit;
      else {
        GAP_START[n] = s;
        GAP_END[n++] = exit;
      }
    }
    if (exit >= to) break;
    s = exit;
    if (mx < my) {
      mx += dX;
      tx += sx;
    } else {
      my += dY;
      ty += sy;
    }
  }
  return n;
}
