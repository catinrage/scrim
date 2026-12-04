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

const DX: readonly number[] = [1, -1, 0, 0, 1, 1, -1, -1];
const DY: readonly number[] = [0, 0, 1, -1, 1, -1, 1, -1];
const DC: readonly number[] = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];
const DIAG_EXTRA = Math.SQRT2 - 1;
const INITIAL_HEAP = 1024;

/** A search's scratch over a grid of `n` tiles (`stamp[i] === gen`: tile i was touched by the search under way). */
interface Scratch {
  gen: number;
  stamp: Uint32Array;
  g: Float32Array;
  came: Int32Array;
  closed: Uint8Array;
  heapI: Int32Array;
  heapF: Float64Array;
}

let scratch: Scratch | null = null;
/** Diagnostic counter of A* searches run (never read by sim logic; used by regression tests). */
let totalSearches = 0;
/** Nodes expanded by the most recent `findPath` call (read synchronously by `bot-nav.ts` for its per-tick node budget). */
let lastExpanded = 0;

/** Total `findPath` searches executed in this process (diagnostics/tests only). */
export const pathfindCount = (): number => totalSearches;

/** Nodes expanded in the immediately preceding `findPath` call. */
export const lastPathExpanded = (): number => lastExpanded;

/** The scratch for a search over `n` tiles, its generation the next (made again for a bigger grid, or every 2^32 searches). */
function scratchFor(n: number): Scratch {
  if (!scratch || scratch.stamp.length < n || scratch.gen >= 0xffffffff) {
    const heapCap = scratch ? scratch.heapI.length : INITIAL_HEAP;
    scratch = {
      gen: 0,
      stamp: new Uint32Array(n),
      g: new Float32Array(n),
      came: new Int32Array(n),
      closed: new Uint8Array(n),
      heapI: new Int32Array(heapCap),
      heapF: new Float64Array(heapCap),
    };
  }
  scratch.gen++;
  return scratch;
}

/** Double the reusable binary heap buffers when a search outgrows them. */
function growHeap(sc: Scratch): void {
  const next = sc.heapI.length * 2;
  const nextI = new Int32Array(next);
  const nextF = new Float64Array(next);
  nextI.set(sc.heapI);
  nextF.set(sc.heapF);
  sc.heapI = nextI;
  sc.heapF = nextF;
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
  lastExpanded = 0;
  const { w, h } = grid;
  if (!grid.isWalkable(gx, gy)) return null;
  const n = w * h;
  const start = sy * w + sx;
  const goal = gy * w + gx;
  if (start === goal) return [];
  totalSearches++;
  // The search's scratch, kept between searches (a big map's arrays were a quarter of a megabyte a search, filled
  // each time): a tile's cost, where it came from and whether it is closed count only where it was touched in this one.
  const sc = scratchFor(n);
  const gen = sc.gen;
  const stamp = sc.stamp;
  const gArr = sc.g;
  const cameArr = sc.came;
  const closedArr = sc.closed;
  let heapI = sc.heapI;
  let heapF = sc.heapF;
  let heapLen = 0;

  const push = (i: number, f: number): void => {
    if (heapLen === heapI.length) {
      growHeap(sc);
      heapI = sc.heapI;
      heapF = sc.heapF;
    }
    let k = heapLen++;
    heapI[k] = i;
    heapF[k] = f;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapF[p]! <= heapF[k]!) break;
      const ti = heapI[p]!;
      const tf = heapF[p]!;
      heapI[p] = heapI[k]!;
      heapF[p] = heapF[k]!;
      heapI[k] = ti;
      heapF[k] = tf;
      k = p;
    }
  };
  const pop = (): number => {
    const top = heapI[0]!;
    heapLen--;
    if (heapLen > 0) {
      heapI[0] = heapI[heapLen]!;
      heapF[0] = heapF[heapLen]!;
      let k = 0;
      for (;;) {
        const l = k * 2 + 1;
        const r = l + 1;
        let m = k;
        if (l < heapLen && heapF[l]! < heapF[m]!) m = l;
        if (r < heapLen && heapF[r]! < heapF[m]!) m = r;
        if (m === k) break;
        const ti = heapI[m]!;
        const tf = heapF[m]!;
        heapI[m] = heapI[k]!;
        heapF[m] = heapF[k]!;
        heapI[k] = ti;
        heapF[k] = tf;
        k = m;
      }
    }
    return top;
  };

  stamp[start] = gen;
  gArr[start] = 0;
  cameArr[start] = -1;
  closedArr[start] = 0;
  const sdx = Math.abs(sx - gx);
  const sdy = Math.abs(sy - gy);
  push(start, Math.max(sdx, sdy) + DIAG_EXTRA * Math.min(sdx, sdy));

  const tileCost = grid.cost;
  let expanded = 0;
  while (heapLen > 0 && expanded < maxNodes) {
    const i = pop();
    if (stamp[i] === gen && closedArr[i]) continue;
    if (i === goal) break;
    if (stamp[i] !== gen) {
      stamp[i] = gen;
      gArr[i] = Infinity;
      cameArr[i] = -1;
    }
    closedArr[i] = 1;
    expanded++;
    const x = i % w;
    const y = (i / w) | 0;
    const gi = gArr[i]!;
    for (let d = 0; d < 8; d++) {
      const dx = DX[d]!;
      const dy = DY[d]!;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (!grid.isWalkable(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!grid.isWalkable(x + dx, y) || !grid.isWalkable(x, y + dy))) continue;
      const ni = ny * w + nx;
      const ng = gi + DC[d]! + (tileCost ? tileCost(nx, ny) : 0);
      const prevG = stamp[ni] === gen ? gArr[ni]! : Infinity;
      if (ng < prevG) {
        if (stamp[ni] !== gen) {
          stamp[ni] = gen;
          closedArr[ni] = 0;
        }
        gArr[ni] = ng;
        cameArr[ni] = i;
        const hdx = Math.abs(nx - gx);
        const hdy = Math.abs(ny - gy);
        push(ni, ng + (Math.max(hdx, hdy) + DIAG_EXTRA * Math.min(hdx, hdy)));
      }
    }
  }
  lastExpanded = expanded;
  if (stamp[goal] !== gen || cameArr[goal] === -1) return null;
  const path: Vec2[] = [];
  for (let i = goal; i !== start; i = cameArr[i]!) path.push({ x: (i % w) + 0.5, y: ((i / w) | 0) + 0.5 });
  return path.reverse();
}
