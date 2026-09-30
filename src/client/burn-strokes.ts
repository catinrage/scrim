/**
 * Burn strokes (the burn paths round): the path a laser's end sweeps over a surface, closed into the segments its
 * burn is stamped in (render/glsl/burn-mark.ts: each segment drawn as the union with the one before it, so a stroke
 * is one continuous line with organic edges, never a row of discs). Pure: no GL, no sim.
 *
 * A stroke lies on one surface — its `key`: the floor at one height, or one plane of wall faces — in that surface's
 * metres (x, y on the floor; along the run and up it on a face). Each frame the point the end is at extends the open
 * segment while the path runs on straight; once the path bends (the new point stands more than STROKE.bend off the
 * line the segment set out along: a curve is followed within a few millimetres), turns back, or the segment is
 * STROKE.long, the segment closes — handed out to be stamped with the start and strength of the one before it — and
 * the next one opens where it ended. A few segments a second for a steady
 * sweep, one a frame at most: the stamps stay bounded however long the beam is held. The stroke ends (its open
 * segment closes) when the end leaves the surface, jumps (STROKE.jump), or the beam goes off.
 *
 * A segment's strength is how slowly it was swept (burnStrength): held still, 1; at STROKE.speed m/s, two thirds;
 * flicked across the floor in a frame or two, about a third — a slow sweep burns a deep, wide line, a fast one a
 * thin scorch.
 */
export const STROKE = {
  /** The open end may stand this far (m) off the line to the new point and still be one segment with it. */
  bend: 0.012,
  /** The longest segment (m). */
  long: 0.5,
  /** A point this near the open end (m) only adds burn time. */
  still: 0.008,
  /** A move longer than this (m) from one frame to the next ends the stroke (the end jumped). */
  jump: 2.5,
  /** The sweep speed (m/s) whose segments burn at two thirds' strength. */
  speed: 1.5,
} as const;

/** A closed segment, to be stamped. */
export interface StrokeSegment {
  /** The surface it lies on. */
  readonly key: string;
  /** Its ends, in the surface's metres. */
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  /** The start of the segment before it and that one's strength (0: this is the stroke's first). */
  readonly px: number;
  readonly py: number;
  readonly prev: number;
  /** 0..1: how deep it burned (burnStrength). */
  readonly strength: number;
  /** The stroke's (every segment of a stroke shares it: its edges' noise). */
  readonly seed: number;
}

/** How deep a segment `length` m long swept in `time` s burns: 1 held still, 2/3 at STROKE.speed, → 0.35 flicked. */
export function burnStrength(length: number, time: number): number {
  const speed = length / Math.max(time, 1e-4);
  return 0.35 + 0.65 * (STROKE.speed / (STROKE.speed + speed));
}

/** One beam's stroke builder (one surface at a time). */
export class StrokeBuilder {
  /** The surface of the stroke under way (null: none). */
  private key: string | null = null;
  /** The open segment: from (sx, sy) to (ex, ey), burning `time` s so far, setting out along (dx, dy) (0, 0: not yet). */
  private sx = 0;
  private sy = 0;
  private ex = 0;
  private ey = 0;
  private dx = 0;
  private dy = 0;
  private time = 0;
  /** The closed segment before it: its start and strength (prev 0: none yet). */
  private px = 0;
  private py = 0;
  private prev = 0;
  private seed = 0;

  constructor(private readonly nextSeed: () => number) {}

  /** Is a stroke under way? */
  get active(): boolean {
    return this.key !== null;
  }

  /** The end is at (x, y) on surface `key` this frame (burning `dt` s more): the segments it closes go to `out`. */
  step(key: string, x: number, y: number, dt: number, out: StrokeSegment[]): void {
    if (this.key !== key || Math.hypot(x - this.ex, y - this.ey) > STROKE.jump) {
      this.end(out);
      this.key = key;
      this.sx = this.ex = x;
      this.sy = this.ey = y;
      this.dx = this.dy = 0;
      this.time = Math.max(0, dt);
      this.prev = 0;
      this.seed = this.nextSeed();
      return;
    }
    this.time += Math.max(0, dt);
    if (Math.hypot(x - this.ex, y - this.ey) < STROKE.still) return;
    if (this.dx !== 0 || this.dy !== 0) {
      // Straight on: the new point stays near the line the segment set out along, ahead of its end, not too far.
      const rx = x - this.sx;
      const ry = y - this.sy;
      const off = Math.abs(this.dx * ry - this.dy * rx);
      const back = this.dx * rx + this.dy * ry < this.dx * (this.ex - this.sx) + this.dy * (this.ey - this.sy) - STROKE.still;
      if (off > STROKE.bend || back || Math.hypot(rx, ry) > STROKE.long) {
        this.close(out);
        this.time = 0;
      }
    }
    this.ex = x;
    this.ey = y;
    if (this.dx === 0 && this.dy === 0) {
      const l = Math.hypot(x - this.sx, y - this.sy);
      if (l >= STROKE.still) {
        this.dx = (x - this.sx) / l;
        this.dy = (y - this.sy) / l;
      }
    }
  }

  /** The end left the surface (or the beam went off): the open segment closes and the stroke ends. */
  end(out: StrokeSegment[]): void {
    if (this.key !== null && Math.hypot(this.ex - this.sx, this.ey - this.sy) > 1e-6) this.close(out);
    this.key = null;
    this.prev = 0;
  }

  private close(out: StrokeSegment[]): void {
    const length = Math.hypot(this.ex - this.sx, this.ey - this.sy);
    const strength = burnStrength(length, this.time);
    out.push({ key: this.key!, ax: this.sx, ay: this.sy, bx: this.ex, by: this.ey, px: this.px, py: this.py, prev: this.prev, strength, seed: this.seed });
    this.px = this.sx;
    this.py = this.sy;
    this.prev = strength;
    this.sx = this.ex;
    this.sy = this.ey;
    this.dx = this.dy = 0;
  }
}
