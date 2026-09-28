/**
 * The spatial hash (foundation §3.3, §7): HASH_CELL-metre cells over the map,
 * each listing the things whose reach — a disc of `extent` round (x, y) —
 * overlaps it (things off the map sit in the edge cells). Derived, never in
 * the state: the World (sim/world/world.ts) puts every soldier and indexed
 * entity in it, re-buckets them at each phase's start (`put`: one integer
 * compare per thing unless it changed cells) and removes what leaves.
 *
 * The gathers return every thing in the cells within `reach` of a point or a
 * segment — a superset: the World pads by HASH_PAD (more than anything moves
 * between two syncs) and tests the live positions itself. No allocation per
 * query: `out` is reused, and a stamp per thing drops the duplicates.
 */

/** Cell size (m). */
export const HASH_CELL = 4;
/**
 * Padding of every query (m): more than anything indexed moves between two
 * syncs (a soldier 0.08 m a tick, a vehicle at 30 m/s 0.47 m).
 */
export const HASH_PAD = 1;

/** What the hash keeps per thing: which cells it is in, and the query stamp. */
export interface HashSlot<T> {
  readonly id: number;
  readonly thing: T;
  layers: number;
  /** Cell range, inclusive (x0 > x1: not bucketed). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  stamp: number;
}

export class SpatialHash<T> {
  readonly cols: number;
  readonly rows: number;
  private readonly cells: HashSlot<T>[][];
  private readonly slots = new Map<number, HashSlot<T>>();
  private stamp = 0;

  /** Cells over a `width` × `height` m map. */
  constructor(
    width: number,
    height: number,
    readonly cell = HASH_CELL,
  ) {
    this.cols = Math.max(1, Math.ceil(width / cell));
    this.rows = Math.max(1, Math.ceil(height / cell));
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
  }

  /** How many things it holds. */
  get size(): number {
    return this.slots.size;
  }

  has(id: number): boolean {
    return this.slots.has(id);
  }

  /** The thing indexed under `id`. */
  thing(id: number): T | undefined {
    return this.slots.get(id)?.thing;
  }

  /** Index `thing` (or move it) under `layers` with its reach, a disc of `extent` round (x, y). */
  put(id: number, thing: T, x: number, y: number, extent: number, layers: number): void {
    const cx0 = this.col(x - extent);
    const cx1 = this.col(x + extent);
    const cy0 = this.row(y - extent);
    const cy1 = this.row(y + extent);
    let s = this.slots.get(id);
    if (!s) {
      s = { id, thing, layers, x0: 1, y0: 1, x1: 0, y1: 0, stamp: 0 };
      this.slots.set(id, s);
    } else if (s.x0 === cx0 && s.x1 === cx1 && s.y0 === cy0 && s.y1 === cy1 && s.layers === layers && s.thing === thing) {
      return;
    } else {
      this.unbucket(s);
    }
    (s as { thing: T }).thing = thing;
    s.layers = layers;
    s.x0 = cx0;
    s.x1 = cx1;
    s.y0 = cy0;
    s.y1 = cy1;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) this.cells[cy * this.cols + cx]!.push(s);
  }

  remove(id: number): void {
    const s = this.slots.get(id);
    if (!s) return;
    this.unbucket(s);
    this.slots.delete(id);
  }

  clear(): void {
    for (const c of this.cells) c.length = 0;
    this.slots.clear();
  }

  /** Every id it holds (any order). */
  ids(): number[] {
    return [...this.slots.keys()];
  }

  /** Things under `layers` in the cells within `reach` of (x, y) — unique, in no order — appended to `out`. */
  gatherNear(x: number, y: number, reach: number, layers: number, out: HashSlot<T>[]): HashSlot<T>[] {
    const stamp = ++this.stamp;
    const cx0 = this.col(x - reach);
    const cx1 = this.col(x + reach);
    const cy0 = this.row(y - reach);
    const cy1 = this.row(y + reach);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) this.take(cy * this.cols + cx, layers, stamp, out);
    return out;
  }

  /**
   * Things under `layers` in the cells within `reach` of the segment
   * (x0, y0)–(x1, y1) — unique, in no order — appended to `out`. Row by row:
   * the cells between the leftmost and rightmost points of the segment inside
   * the row's band widened by `reach`.
   */
  gatherAlong(x0: number, y0: number, x1: number, y1: number, reach: number, layers: number, out: HashSlot<T>[]): HashSlot<T>[] {
    const stamp = ++this.stamp;
    const c = this.cell;
    const cy0 = this.row(Math.min(y0, y1) - reach);
    const cy1 = this.row(Math.max(y0, y1) + reach);
    const dy = y1 - y0;
    for (let cy = cy0; cy <= cy1; cy++) {
      // The band of rows this cell row covers, widened by the reach (the edge rows reach out for ever: clamped things).
      const lo = cy === 0 ? -Infinity : cy * c - reach;
      const hi = cy === this.rows - 1 ? Infinity : (cy + 1) * c + reach;
      let t0 = 0;
      let t1 = 1;
      if (Math.abs(dy) > 1e-12) {
        const ta = (lo - y0) / dy;
        const tb = (hi - y0) / dy;
        t0 = Math.max(0, Math.min(ta, tb));
        t1 = Math.min(1, Math.max(ta, tb));
        if (t0 > t1) continue;
      } else if (y0 < lo || y0 > hi) {
        continue;
      }
      const xa = x0 + (x1 - x0) * t0;
      const xb = x0 + (x1 - x0) * t1;
      const cx0 = this.col(Math.min(xa, xb) - reach);
      const cx1 = this.col(Math.max(xa, xb) + reach);
      for (let cx = cx0; cx <= cx1; cx++) this.take(cy * this.cols + cx, layers, stamp, out);
    }
    return out;
  }

  /**
   * Problems in the buckets against where the things were last put — each in
   * exactly the cells of its range, nothing else anywhere ([] when sound).
   * Tests only.
   */
  problems(): string[] {
    const out: string[] = [];
    const count = new Map<HashSlot<T>, number>();
    this.cells.forEach((cell, i) => {
      const cx = i % this.cols;
      const cy = Math.floor(i / this.cols);
      for (const s of cell) {
        count.set(s, (count.get(s) ?? 0) + 1);
        if (this.slots.get(s.id) !== s) out.push(`cell ${cx},${cy} holds ${s.id}, which the hash does not know`);
        else if (cx < s.x0 || cx > s.x1 || cy < s.y0 || cy > s.y1) out.push(`cell ${cx},${cy} holds ${s.id} outside its range`);
      }
    });
    for (const s of this.slots.values()) {
      const want = (s.x1 - s.x0 + 1) * (s.y1 - s.y0 + 1);
      if ((count.get(s) ?? 0) !== want) out.push(`${s.id} is in ${count.get(s) ?? 0} cells, not ${want}`);
    }
    return out;
  }

  /** The cell range a disc covers, as `put` would bucket it (tests). */
  rangeOf(x: number, y: number, extent: number): [number, number, number, number] {
    return [this.col(x - extent), this.row(y - extent), this.col(x + extent), this.row(y + extent)];
  }

  /** The range a thing is bucketed over (tests). */
  slotRange(id: number): [number, number, number, number] | null {
    const s = this.slots.get(id);
    return s ? [s.x0, s.y0, s.x1, s.y1] : null;
  }

  private take(i: number, layers: number, stamp: number, out: HashSlot<T>[]): void {
    for (const s of this.cells[i]!) {
      if (s.stamp === stamp || (s.layers & layers) === 0) continue;
      s.stamp = stamp;
      out.push(s);
    }
  }

  private unbucket(s: HashSlot<T>): void {
    for (let cy = s.y0; cy <= s.y1; cy++) {
      for (let cx = s.x0; cx <= s.x1; cx++) {
        const cell = this.cells[cy * this.cols + cx]!;
        const k = cell.indexOf(s);
        if (k < 0) continue;
        cell[k] = cell[cell.length - 1]!;
        cell.pop();
      }
    }
    s.x0 = 1;
    s.x1 = 0;
  }

  private col(x: number): number {
    const c = Math.floor(x / this.cell);
    return c > 0 ? (c < this.cols ? c : this.cols - 1) : 0;
  }

  private row(y: number): number {
    const r = Math.floor(y / this.cell);
    return r > 0 ? (r < this.rows ? r : this.rows - 1) : 0;
  }
}
