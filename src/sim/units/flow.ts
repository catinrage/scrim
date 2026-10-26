/**
 * Flow fields (sim/units/README.md): for a goal tile, every walkable tile's walking distance to it (m), by Dijkstra
 * over the tile grid — eight ways, never cutting a blocked corner, a tile beside a wall dearer by WALL_COST so a lane
 * keeps to the middle of its street. A unit walks downhill on it (`flowStep`): hundreds of units share one field per
 * point of their lanes, so pathing costs nothing per unit beyond a look at eight numbers.
 *
 * A field is a pure function of the tiles: it is derived, never in the state, cached by map and goal and made again
 * when the map's tiles change (`GameMap.version`). The same tiles give the same field in every process.
 *
 * The buildings standing on the map block tiles too (`setFlowBlockers`: the tiles under their boxes, by a key of
 * what stands): a base full of spawners is walked round, not into. A new key makes the fields again.
 */
import type { GameMap } from "../game-map";

/** What stepping onto a tile beside a blocked one costs beyond the step (m). */
export const WALL_COST = 0.75;
/** A unit this close (m) to what the field says is the way there walks straight at its goal. */
const STRAIGHT_SLACK = 0.75;

interface Fields {
  version: number;
  /** The blockers' key the fields were made for ("": none). */
  blockers: string;
  byGoal: Map<number, Float32Array>;
  /** Per tile: walkable (1) or not; beside a blocked tile (1) or not — the tiles' part of every field, made once. */
  open: Uint8Array;
  near: Uint8Array;
}

/** The most fields kept for one map: the least recently asked goes first (a rally point dragged along makes many). */
export const FIELDS_KEPT = 96;

const cache = new WeakMap<GameMap, Fields>();

/** The tiles blocked beyond the map's own (1: a building stands on it), and a key of what blocks them. */
interface Blockers {
  readonly key: string;
  readonly tiles: Uint8Array;
}

const blockersOf = new WeakMap<GameMap, Blockers>();

/** The tiles of `map` that what stands on it blocks (`tiles`: w × h, 1 blocked), under `key`; the fields follow a new key. */
export function setFlowBlockers(map: GameMap, key: string, tiles: Uint8Array): void {
  if (blockersOf.get(map)?.key === key) return;
  blockersOf.set(map, { key, tiles });
}

/** The key of the blockers `map`'s fields are made with now ("": none). */
export const flowBlockersKey = (map: GameMap): string => blockersOf.get(map)?.key ?? "";

/** Is tile (x, y) of `map` blocked: its own tile, or a building on it. */
function blockedAt(map: GameMap, x: number, y: number): boolean {
  if (map.isBlocked(x, y)) return true;
  const b = blockersOf.get(map);
  return b !== undefined && b.tiles[y * map.w + x] === 1;
}

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
const COST = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

/** The fields of `map` for its tiles and blockers as they are now (a new cache when either changed). */
function fieldsOf(map: GameMap): Fields {
  let f = cache.get(map);
  const blockers = flowBlockersKey(map);
  if (!f || f.version !== map.version || f.blockers !== blockers) {
    f = { version: map.version, blockers, byGoal: new Map(), ...masks(map) };
    cache.set(map, f);
  }
  return f;
}

/** Per tile of `map`, as the fields see it now: walkable (1) or not (its own tile or a building's). Read only. */
export const openTiles = (map: GameMap): Uint8Array => fieldsOf(map).open;

/** The field to goal tile index `goal` on `map` (made now if the cache has none for the tiles as they are). */
export function flowField(map: GameMap, goal: number): Float32Array {
  const f = fieldsOf(map);
  let field = f.byGoal.get(goal);
  if (field) {
    // Asked again: the most recent (a Map keeps its keys in the order they were set).
    f.byGoal.delete(goal);
  } else {
    field = buildField(map, f, goal);
    if (f.byGoal.size >= FIELDS_KEPT) f.byGoal.delete(f.byGoal.keys().next().value!);
  }
  f.byGoal.set(goal, field);
  return field;
}

/** How many fields the cache holds for `map` now (the bench's, the tests'). */
export const fieldsCached = (map: GameMap): number => cache.get(map)?.byGoal.size ?? 0;

/** The walkable tile nearest to (x, y) (its index), searched outward ring by ring; -1: none within `radius` tiles. */
export function goalTile(map: GameMap, x: number, y: number, radius = 6): number {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (let r = 0; r <= radius; r++) {
    for (let oy = -r; oy <= r; oy++) {
      for (let ox = -r; ox <= r; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
        const cx = tx + ox;
        const cy = ty + oy;
        if (map.inBounds(cx, cy) && !blockedAt(map, cx, cy)) return cy * map.w + cx;
      }
    }
  }
  return -1;
}

function masks(map: GameMap): { open: Uint8Array; near: Uint8Array } {
  const { w, h } = map;
  const open = new Uint8Array(w * h);
  const near = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (blockedAt(map, x, y)) {
        open[i] = 0;
        continue;
      }
      open[i] = 1;
      for (let d = 0; d < 8; d++) {
        const nx = x + DX[d]!;
        const ny = y + DY[d]!;
        if (map.isBlocked(nx, ny) || (map.inBounds(nx, ny) && blockedAt(map, nx, ny))) {
          near[i] = 1;
          break;
        }
      }
    }
  }
  return { open, near };
}

let heap: Heap | null = null;

function buildField(map: GameMap, masks: { readonly open: Uint8Array; readonly near: Uint8Array }, goal: number): Float32Array {
  const { w, h } = map;
  const n = w * h;
  const { open, near } = masks;
  const dist = new Float32Array(n).fill(Number.POSITIVE_INFINITY);
  if (goal < 0 || goal >= n || !open[goal]) return dist;
  if (!heap || heap.room < n * 8) heap = new Heap(n);
  heap.size = 0;
  dist[goal] = 0;
  heap.push(goal, 0);
  while (heap.size > 0) {
    const i = heap.pop();
    const di = heap.lastKey;
    if (di > dist[i]!) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (let d = 0; d < 8; d++) {
      const nx = x + DX[d]!;
      const ny = y + DY[d]!;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (!open[j]) continue;
      // Diagonals never cut a corner: both tiles beside the step must be open.
      if (d >= 4 && (!open[y * w + nx] || !open[ny * w + x])) continue;
      // (Held as the field holds it, a float32: a key the field rounded is not taken for a stale one.)
      const nd = Math.fround(di + COST[d]! + (near[j] ? WALL_COST : 0));
      if (nd < dist[j]!) {
        dist[j] = nd;
        heap.push(j, nd);
      }
    }
  }
  return dist;
}

/**
 * Which way a body at (x, y) walks to the goal of `field` (whose goal point is (gx, gy)), into `out` as a unit vector;
 * false: no way from here (a tile the field never reached), and `out` points straight at the goal.
 */
export function flowStep(map: GameMap, field: Float32Array, x: number, y: number, gx: number, gy: number, out: { x: number; y: number }): boolean {
  const w = map.w;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const here = map.inBounds(tx, ty) ? field[ty * w + tx]! : Number.POSITIVE_INFINITY;
  const sx = gx - x;
  const sy = gy - y;
  const straight = Math.sqrt(sx * sx + sy * sy);
  // Where the field's way is no longer than the straight line (nothing stands between), walk the straight line.
  if (here !== Number.POSITIVE_INFINITY && here <= straight + STRAIGHT_SLACK) {
    unit(sx, sy, out);
    return true;
  }
  let best = here;
  let bx = -1;
  let by = -1;
  for (let d = 0; d < 8; d++) {
    const nx = tx + DX[d]!;
    const ny = ty + DY[d]!;
    if (!map.inBounds(nx, ny)) continue;
    const v = field[ny * w + nx]!;
    if (v >= best) continue;
    if (d >= 4 && (field[ty * w + nx] === Number.POSITIVE_INFINITY || field[ny * w + tx] === Number.POSITIVE_INFINITY)) continue;
    best = v;
    bx = nx;
    by = ny;
  }
  if (bx < 0) {
    // Nowhere lower: on a tile the field never reached (pressed against a building's box, say), straight at the goal.
    unit(sx, sy, out);
    return here !== Number.POSITIVE_INFINITY;
  }
  unit(bx + 0.5 - x, by + 0.5 - y, out);
  return true;
}

function unit(dx: number, dy: number, out: { x: number; y: number }): void {
  const l = Math.sqrt(dx * dx + dy * dy);
  out.x = l > 1e-9 ? dx / l : 0;
  out.y = l > 1e-9 ? dy / l : 0;
}

/** A binary min-heap of tile indices by key; equal keys leave in a fixed order (the same tiles, the same field). */
class Heap {
  private readonly ids: Int32Array;
  private readonly keys: Float64Array;
  size = 0;
  lastKey = 0;
  readonly room: number;

  constructor(n: number) {
    // A tile is pushed at most once per improvement: eight neighbours each, so 8n bounds it.
    this.room = Math.max(16, n * 8);
    this.ids = new Int32Array(this.room);
    this.keys = new Float64Array(this.room);
  }

  push(id: number, key: number): void {
    let i = this.size++;
    const ids = this.ids;
    const keys = this.keys;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p]! < key || (keys[p] === key && ids[p]! < id)) break;
      ids[i] = ids[p]!;
      keys[i] = keys[p]!;
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop(): number {
    const ids = this.ids;
    const keys = this.keys;
    const top = ids[0]!;
    this.lastKey = keys[0]!;
    const n = --this.size;
    const id = ids[n]!;
    const key = keys[n]!;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && (keys[c + 1]! < keys[c]! || (keys[c + 1] === keys[c] && ids[c + 1]! < ids[c]!))) c++;
      if (key < keys[c]! || (key === keys[c] && id < ids[c]!)) break;
      ids[i] = ids[c]!;
      keys[i] = keys[c]!;
      i = c;
    }
    ids[i] = id;
    keys[i] = key;
    return top;
  }
}
