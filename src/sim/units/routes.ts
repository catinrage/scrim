/**
 * A lane's other ways (sim/units/README.md): the side streets, alleys and squares a squad may take instead of the
 * lane's own line, found once as the lane is laid (`laneRoutes`) and kept on it (`LaneEntity.routes`). The lane says
 * where to go; a route is another way to get there, so a side's squads come at the enemy down more than one street.
 *
 * A route is the shortest way from the lane's start to its end through one **via** tile — a walkable tile off the
 * lane's line (VIA_OFF m at least), about the middle of the way, the whole way no more than DETOUR times the lane's.
 * The flow fields to the lane's two ends give every tile's way there and back at once, so a via costs a look at two
 * numbers. Most vias are no way at all; a route is kept only if
 *
 * - it is not a **poke**: walked into a dead end and out again (its way out runs back along its way in);
 * - it is not **the lane's own** way, or another route's, but a little to one side (most of it within LIKE m of it).
 *
 * The cheapest go first (the shortest detour), up to ROUTES_KEPT. A route is kept as its corners: points with a clear
 * straight line between each and the next (within BEND m of the way walked), so a unit on it walks straight from
 * corner to corner, needing no field of its own.
 *
 * Derived from the tiles alone (and the lane's points): the same map gives the same routes in every process.
 */
import type { GameMap } from "../game-map";
import { flowField, goalTile, openTiles } from "./flow";

/** How many other ways a lane keeps, at most. */
export const ROUTES_KEPT = 3;
/** A via this far (m) from the lane's line at least. */
const VIA_OFF = 9;
/** A route no longer than this times the lane's own way. */
const DETOUR = 1.3;
/** A via between these shares of the way (its way from the start over the whole). */
const VIA_FROM = 0.25;
const VIA_TO = 0.75;
/** Vias are looked for on every STEP-th tile each way. */
const STEP = 3;
/** Tiles within this (tiles) of a way count as on it; a route this much (share) on another's is the same way. */
const LIKE = 2;
const SAME = 0.6;
/** A way out this much (share) back along its way in is a poke. */
const POKE = 0.2;
/** A corner's straight line to the next keeps within this (m) of the way walked, and this (m) clear of walls. */
const BEND = 2.5;
const CLEAR = 0.6;

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];

/** The other ways along a lane through `path` (its points, from its start), each flat: [x0, y0, x1, y1, …]. */
export function laneRoutes(map: GameMap, path: readonly { readonly x: number; readonly y: number }[]): number[][] {
  if (path.length < 2) return [];
  const first = path[0]!;
  const last = path[path.length - 1]!;
  const s = goalTile(map, first.x, first.y);
  const t = goalTile(map, last.x, last.y);
  if (s < 0 || t < 0) return [];
  // (Asked for again below, never kept: fields made and touched again are the cache's to keep.)
  const fromStart = flowField(map, s);
  const toEnd = flowField(map, t);
  const whole = toEnd[s]!;
  if (!Number.isFinite(whole) || whole <= 0) return [];
  // The lane's own way: down the field of each of its points in turn.
  const lane: number[] = [];
  let at = s;
  for (let k = 1; k < path.length; k++) {
    const g = goalTile(map, path[k]!.x, path[k]!.y);
    if (g < 0) continue;
    const leg = descend(map, flowField(map, g), at);
    for (const i of leg) lane.push(i);
    at = leg[leg.length - 1]!;
  }
  const marks = [mark(map, lane)];
  const vias: { i: number; cost: number; off: number }[] = [];
  for (let y = 1; y < map.h; y += STEP) {
    for (let x = 1; x < map.w; x += STEP) {
      const i = y * map.w + x;
      const a = fromStart[i]!;
      const b = toEnd[i]!;
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const share = a / (a + b);
      if (share < VIA_FROM || share > VIA_TO || a + b > whole * DETOUR) continue;
      const off = offPath(x + 0.5, y + 0.5, path);
      if (off >= VIA_OFF) vias.push({ i, cost: a + b, off });
    }
  }
  // The shortest detours first; of two as short, the further off; then by tile (one order in every process).
  vias.sort((p, q) => p.cost - q.cost || q.off - p.off || p.i - q.i);
  const routes: number[][] = [];
  for (const v of vias) {
    if (routes.length >= ROUTES_KEPT) break;
    const into = descend(map, fromStart, v.i).reverse();
    const out = descend(map, toEnd, v.i);
    if (onWay(map, out, mark(map, into)) > POKE) continue;
    const way = into.concat(out.slice(1));
    if (marks.some((m) => onWay(map, way, m) > SAME)) continue;
    marks.push(mark(map, way));
    routes.push(corners(map, way));
  }
  return routes;
}

/** Tiles from `from` down `field` to its goal (`from` first), never cutting a corner the field cannot. */
function descend(map: GameMap, field: Float32Array, from: number): number[] {
  const w = map.w;
  const way = [from];
  let i = from;
  for (let n = 0; n < map.w * map.h && field[i]! > 0; n++) {
    const x = i % w;
    const y = (i - x) / w;
    let best = field[i]!;
    let next = -1;
    for (let d = 0; d < 8; d++) {
      const nx = x + DX[d]!;
      const ny = y + DY[d]!;
      if (!map.inBounds(nx, ny)) continue;
      const j = ny * w + nx;
      if (d >= 4 && (!Number.isFinite(field[y * w + nx]!) || !Number.isFinite(field[ny * w + x]!))) continue;
      if (field[j]! < best) {
        best = field[j]!;
        next = j;
      }
    }
    if (next < 0) break;
    i = next;
    way.push(i);
  }
  return way;
}

/** The tiles within LIKE of `way`, marked. */
function mark(map: GameMap, way: readonly number[]): Uint8Array {
  const m = new Uint8Array(map.w * map.h);
  for (const i of way) {
    const x = i % map.w;
    const y = (i - x) / map.w;
    for (let oy = -LIKE; oy <= LIKE; oy++) {
      for (let ox = -LIKE; ox <= LIKE; ox++) {
        if (map.inBounds(x + ox, y + oy)) m[(y + oy) * map.w + x + ox] = 1;
      }
    }
  }
  return m;
}

/** The share of `way`'s tiles on the marked way. */
function onWay(_map: GameMap, way: readonly number[], marked: Uint8Array): number {
  if (way.length === 0) return 0;
  let n = 0;
  for (const i of way) n += marked[i]!;
  return n / way.length;
}

/** How far (m) (x, y) lies from the polyline `path`. */
function offPath(x: number, y: number, path: readonly { readonly x: number; readonly y: number }[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < path.length; i++) best = Math.min(best, offSegment(x, y, path[i]!.x, path[i]!.y, path[i + 1]!.x, path[i + 1]!.y));
  return best;
}

function offSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  const ex = x - ax - dx * t;
  const ey = y - ay - dy * t;
  return Math.sqrt(ex * ex + ey * ey);
}

/** `way`'s corners, flat: from its first tile, each the furthest along it with a clear line from the last kept. */
function corners(map: GameMap, way: readonly number[]): number[] {
  const w = map.w;
  const px = (k: number): number => (way[k]! % w) + 0.5;
  const py = (k: number): number => Math.floor(way[k]! / w) + 0.5;
  const out = [px(0), py(0)];
  let a = 0;
  while (a < way.length - 1) {
    let b = way.length - 1;
    while (b > a + 1 && !straight(map, way, a, b, px, py)) b--;
    out.push(px(b), py(b));
    a = b;
  }
  return out;
}

/** Is the line from `way`'s tile `a` to tile `b` clear, and the way between within BEND of it? */
function straight(map: GameMap, _way: readonly number[], a: number, b: number, px: (k: number) => number, py: (k: number) => number): boolean {
  const ax = px(a);
  const ay = py(a);
  const bx = px(b);
  const by = py(b);
  for (let k = a + 1; k < b; k++) if (offSegment(px(k), py(k), ax, ay, bx, by) > BEND) return false;
  return lineClear(map, ax, ay, bx, by, CLEAR);
}

/** Is the straight line from (ax, ay) to (bx, by) walkable for a body `r` m wide either side (tiles and buildings)? */
export function lineClear(map: GameMap, ax: number, ay: number, bx: number, by: number, r: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.sqrt(dx * dx + dy * dy);
  const n = Math.max(1, Math.ceil(d / 0.5));
  // Across the line, either side.
  const sx = d > 0 ? (-dy / d) * r : 0;
  const sy = d > 0 ? (dx / d) * r : 0;
  const open = openTiles(map);
  const at = (x: number, y: number): boolean => {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    return tx >= 0 && ty >= 0 && tx < map.w && ty < map.h && open[ty * map.w + tx] === 1;
  };
  for (let k = 0; k <= n; k++) {
    const x = ax + (dx * k) / n;
    const y = ay + (dy * k) / n;
    if (!at(x, y) || !at(x + sx, y + sy) || !at(x - sx, y - sy)) return false;
  }
  return true;
}
