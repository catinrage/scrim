import type { Vec2 } from "../core/math";

export interface WalkGrid {
  readonly w: number;
  readonly h: number;
  isWalkable(tx: number, ty: number): boolean;
  /**
   * What stepping onto a tile costs beyond the step itself (tiles; absent: nothing): a shut door a bot can open is
   * walkable, at a price (sim/bot-doors.ts) — a way round that is not much longer is taken instead.
   */
  cost?(tx: number, ty: number): number;
}

const DIRS: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/** A search's scratch over a grid of `n` tiles (`stamp[i] === gen`: tile i was touched by the search under way). */
interface Scratch {
  gen: number;
  stamp: Uint32Array;
  g: Float32Array;
  came: Int32Array;
  closed: Uint8Array;
}

let scratch: Scratch | null = null;

/** The scratch for a search over `n` tiles, its generation the next (made again for a bigger grid, or every 2^32 searches). */
function scratchFor(n: number): Scratch {
  if (!scratch || scratch.stamp.length < n || scratch.gen >= 0xffffffff) {
    scratch = { gen: 0, stamp: new Uint32Array(n), g: new Float32Array(n), came: new Int32Array(n), closed: new Uint8Array(n) };
  }
  scratch.gen++;
  return scratch;
}

/** Nearest walkable tile to (tx, ty) within `radius`, or null. */
export function nearestWalkable(grid: WalkGrid, tx: number, ty: number, radius = 3): Vec2 | null {
  if (grid.isWalkable(tx, ty)) return { x: tx, y: ty };
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const d = dx * dx + dy * dy;
      if (d < bestD && grid.isWalkable(tx + dx, ty + dy)) {
        bestD = d;
        best = { x: tx + dx, y: ty + dy };
      }
    }
  }
  return best;
}

/**
 * A* over tiles with 8-way movement (no corner cutting).
 * Returns tile centers from start (exclusive) to goal (inclusive), or null.
 */
export function findPath(grid: WalkGrid, sx: number, sy: number, gx: number, gy: number, maxNodes = 4000): Vec2[] | null {
  const { w, h } = grid;
  if (!grid.isWalkable(gx, gy)) return null;
  const n = w * h;
  const start = sy * w + sx;
  const goal = gy * w + gx;
  if (start === goal) return [];
  // The search's scratch, kept between searches (a big map's three arrays were a quarter of a megabyte a search, filled
  // each time): a tile's cost, where it came from and whether it is closed count only where it was touched in this one.
  const sc = scratchFor(n);
  const gen = sc.gen;
  const stamp = sc.stamp;
  const gArr = sc.g;
  const cameArr = sc.came;
  const closedArr = sc.closed;
  const touch = (i: number): void => {
    if (stamp[i] === gen) return;
    stamp[i] = gen;
    gArr[i] = Infinity;
    cameArr[i] = -1;
    closedArr[i] = 0;
  };
  const g = { get: (i: number): number => (stamp[i] === gen ? gArr[i]! : Infinity), set: (i: number, v: number): void => void (touch(i), (gArr[i] = v)) };
  const open: { i: number; f: number }[] = [];
  const heur = (i: number) => {
    const dx = Math.abs((i % w) - gx);
    const dy = Math.abs(((i / w) | 0) - gy);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  const push = (i: number, f: number) => {
    open.push({ i, f });
    let k = open.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (open[p]!.f <= open[k]!.f) break;
      [open[p], open[k]] = [open[k]!, open[p]!];
      k = p;
    }
  };
  const pop = () => {
    const top = open[0]!;
    const last = open.pop()!;
    if (open.length > 0) {
      open[0] = last;
      let k = 0;
      for (;;) {
        const l = k * 2 + 1;
        const r = l + 1;
        let m = k;
        if (l < open.length && open[l]!.f < open[m]!.f) m = l;
        if (r < open.length && open[r]!.f < open[m]!.f) m = r;
        if (m === k) break;
        [open[m], open[k]] = [open[k]!, open[m]!];
        k = m;
      }
    }
    return top;
  };

  g.set(start, 0);
  push(start, heur(start));
  let expanded = 0;
  while (open.length > 0 && expanded < maxNodes) {
    const { i } = pop();
    if (stamp[i] === gen && closedArr[i]) continue;
    if (i === goal) break;
    touch(i);
    closedArr[i] = 1;
    expanded++;
    const x = i % w;
    const y = (i / w) | 0;
    for (const [dx, dy, cost] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (!grid.isWalkable(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!grid.isWalkable(x + dx, y) || !grid.isWalkable(x, y + dy))) continue;
      const ni = ny * w + nx;
      const ng = g.get(i) + cost + (grid.cost ? grid.cost(nx, ny) : 0);
      if (ng < g.get(ni)) {
        g.set(ni, ng);
        cameArr[ni] = i;
        push(ni, ng + heur(ni));
      }
    }
  }
  if (stamp[goal] !== gen || cameArr[goal] === -1) return null;
  const path: Vec2[] = [];
  for (let i = goal; i !== start; i = cameArr[i]!) path.push({ x: (i % w) + 0.5, y: ((i / w) | 0) + 0.5 });
  return path.reverse();
}
