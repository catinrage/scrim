/**
 * Ways over the tiles a bot walks (sim/bot-nav.ts `botGrid`), for Strike's bots' reading of a map
 * (sim/strike/bot-spots.ts): how far every tile is from a set of tiles by the way there — a walk along the grid, a
 * diagonal step only where both its sides are open, as A* walks (sim/pathfinding.ts) —, and the nearest place out of
 * a blast. Derived, never state.
 */
import * as smath from "../../core/smath";
import { botGrid } from "../bot-nav";
import type { GameMap } from "../game-map";
import type { WalkGrid } from "../pathfinding";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The eight steps from a tile (the four straight ones first), and what each costs (m). */
export const STEPS: readonly (readonly [dx: number, dy: number, cost: number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/** Each walkable tile of `grid` (x, y, its index), row by row. */
export function forTiles(grid: WalkGrid, f: (tx: number, ty: number, i: number) => void): void {
  for (let ty = 0; ty < grid.h; ty++) for (let tx = 0; tx < grid.w; tx++) if (grid.isWalkable(tx, ty)) f(tx, ty, ty * grid.w + tx);
}

/** May a walker step from tile (tx, ty) by (dx, dy) — onto open floor, and, on a diagonal, round no corner? */
export function canStep(grid: WalkGrid, tx: number, ty: number, dx: number, dy: number): boolean {
  const nx = tx + dx;
  const ny = ty + dy;
  if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h || !grid.isWalkable(nx, ny)) return false;
  return dx === 0 || dy === 0 || (grid.isWalkable(tx + dx, ty) && grid.isWalkable(tx, ty + dy));
}

/** The way (m) to the nearest of `sources` (tile indices) from every tile of `grid` (-1: no way there). */
export function field(grid: WalkGrid, sources: readonly number[]): Float64Array {
  const w = grid.w;
  const d = new Float64Array(w * grid.h).fill(-1);
  const heap = new Heap();
  for (const i of sources) {
    d[i] = 0;
    heap.push(i, 0);
  }
  while (heap.size > 0) {
    const di = heap.topCost();
    const i = heap.pop();
    if (di > d[i]!) continue;
    const tx = i % w;
    const ty = (i - tx) / w;
    for (const [dx, dy, cost] of STEPS) {
      if (!canStep(grid, tx, ty, dx, dy)) continue;
      const j = (ty + dy) * w + tx + dx;
      const nd = di + cost;
      if (d[j]! >= 0 && d[j]! <= nd) continue;
      d[j] = nd;
      heap.push(j, nd);
    }
  }
  return d;
}

/** A binary min-heap of tiles by cost. */
class Heap {
  private readonly items: number[] = [];
  private readonly costs: number[] = [];
  get size(): number {
    return this.items.length;
  }
  topCost(): number {
    return this.costs[0]!;
  }
  push(i: number, c: number): void {
    const { items, costs } = this;
    let k = items.length;
    items.push(i);
    costs.push(c);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (costs[p]! <= c) break;
      items[k] = items[p]!;
      costs[k] = costs[p]!;
      k = p;
    }
    items[k] = i;
    costs[k] = c;
  }
  pop(): number {
    const { items, costs } = this;
    const top = items[0]!;
    const li = items.pop()!;
    const lc = costs.pop()!;
    const n = items.length;
    if (n === 0) return top;
    let k = 0;
    for (;;) {
      const l = 2 * k + 1;
      if (l >= n) break;
      const r = l + 1;
      const m = r < n && costs[r]! < costs[l]! ? r : l;
      if (costs[m]! >= lc) break;
      items[k] = items[m]!;
      costs[k] = costs[m]!;
      k = m;
    }
    items[k] = li;
    costs[k] = lc;
    return top;
  }
}

/**
 * The tiles from tile `from` down field `d` to where it is nought (one of its sources), each step to the neighbour
 * nearest by it (the first among equals): the shortest way there, `from` first. Empty: no way leads there.
 */
export function descend(grid: WalkGrid, d: Float64Array, from: number): number[] {
  const w = grid.w;
  if (d[from]! < 0) return [];
  const out = [from];
  let i = from;
  for (let n = 0; n < w * grid.h && d[i]! > 0; n++) {
    const tx = i % w;
    const ty = (i - tx) / w;
    let next = -1;
    for (const [dx, dy] of STEPS) {
      if (!canStep(grid, tx, ty, dx, dy)) continue;
      const j = (ty + dy) * w + tx + dx;
      if (d[j]! >= 0 && d[j]! < d[i]! && (next < 0 || d[j]! < d[next]!)) next = j;
    }
    if (next < 0) break;
    out.push(next);
    i = next;
  }
  return out;
}

/** A tile's centre (m). */
export const centreOf = (i: number, w: number): Point => ({ x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 });

/**
 * The nearest place, by the way there from (x, y), at least `radius` m from (bx, by) as the crow flies: out of a
 * blast there (null: there is none).
 */
export function escapeFrom(map: GameMap, x: number, y: number, bx: number, by: number, radius: number): Point | null {
  const grid = botGrid(map);
  const w = grid.w;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!map.inBounds(tx, ty)) return null;
  const seen = new Uint8Array(w * grid.h);
  const queue = new Int32Array(w * grid.h);
  let head = 0;
  let tail = 0;
  queue[tail++] = ty * w + tx;
  seen[ty * w + tx] = 1;
  while (head < tail) {
    const i = queue[head++]!;
    const cx = i % w;
    const cy = (i - cx) / w;
    if (grid.isWalkable(cx, cy) && smath.hypot(cx + 0.5 - bx, cy + 0.5 - by) >= radius) return { x: cx + 0.5, y: cy + 0.5 };
    for (const [dx, dy] of STEPS) {
      const j = (cy + dy) * w + cx + dx;
      if (!canStep(grid, cx, cy, dx, dy) || seen[j] === 1) continue;
      seen[j] = 1;
      queue[tail++] = j;
    }
  }
  return null;
}
