/**
 * The loop a backdrop's camera drifts along (client/looks/backdrops.ts
 * `BackdropDef.path`): a smooth closed curve through the definition's points
 * (a Catmull–Rom spline, round and round), walked at a steady pace. The curve
 * is sampled once into a table of lengths, so a point a given distance along
 * it costs a short search and no allocation.
 */
import type { Point } from "../camera";

/** Samples per leg of the loop: a leg of a few metres bends by centimetres between two. */
const SAMPLES = 24;

/** A point of the Catmull–Rom curve from `b` to `c` (its neighbours `a` and `d`), at `t` 0..1. */
function spline(a: number, b: number, c: number, d: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
}

export class CameraLoop {
  /** The loop's length (m): 0 for a single point, where the camera stands. */
  readonly length: number;
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  /** Distance along the loop at each sample (the last: the whole loop, back at the first). */
  private readonly at: Float64Array;

  constructor(points: readonly (readonly [number, number])[]) {
    if (points.length === 0) throw new Error("A camera loop needs at least one point");
    const n = points.length;
    const count = n === 1 ? 1 : n * SAMPLES + 1;
    this.xs = new Float64Array(count);
    this.ys = new Float64Array(count);
    this.at = new Float64Array(count);
    const p = (i: number): readonly [number, number] => points[((i % n) + n) % n]!;
    for (let k = 0; k < count; k++) {
      const leg = Math.floor(k / SAMPLES);
      const t = (k % SAMPLES) / SAMPLES;
      this.xs[k] = spline(p(leg - 1)[0], p(leg)[0], p(leg + 1)[0], p(leg + 2)[0], t);
      this.ys[k] = spline(p(leg - 1)[1], p(leg)[1], p(leg + 1)[1], p(leg + 2)[1], t);
      this.at[k] = k === 0 ? 0 : this.at[k - 1]! + Math.hypot(this.xs[k]! - this.xs[k - 1]!, this.ys[k]! - this.ys[k - 1]!);
    }
    this.length = this.at[count - 1]!;
  }

  /** The point `distance` metres along the loop (any distance: it goes round), written into `out`. */
  point(distance: number, out: Point): Point {
    const last = this.at.length - 1;
    if (this.length <= 0) {
      out.x = this.xs[0]!;
      out.y = this.ys[0]!;
      return out;
    }
    const d = ((distance % this.length) + this.length) % this.length;
    // The last sample whose distance is at or before `d`.
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.at[mid]! <= d) lo = mid;
      else hi = mid;
    }
    const span = this.at[hi]! - this.at[lo]!;
    const t = span > 0 ? (d - this.at[lo]!) / span : 0;
    out.x = this.xs[lo]! + (this.xs[hi]! - this.xs[lo]!) * t;
    out.y = this.ys[lo]! + (this.ys[hi]! - this.ys[lo]!) * t;
    return out;
  }
}
