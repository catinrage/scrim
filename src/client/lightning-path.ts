/**
 * The shape of a bolt of lightning (the elements: client/systems/arcana/lightning.ts draws it; the sky's own strikes
 * are client/lightning.ts): its channel as a jagged line with forks, and how it flickers. Pure: the same seed, the
 * same path.
 *
 * - **The channel** runs from where it leaves to where it lands in pieces about `piece` m long, strayed off the
 *   straight line by a random walk tied down at both ends (so it leaves the staff and lands on the body exactly, and
 *   wanders most in between), a little up and down too.
 * - **Forks** leave it every `forkEvery` m or so, to one side or the other, each a few pieces long — a share of what
 *   is left of the channel —, thinner than it and thinning to their tips.
 * - **Strokes**: it is struck several times over its life, each stroke dimmer than the last and dying fast.
 */
import { Rng } from "../core/rng";
import type { LightningLook } from "./looks/element-looks";

/** A point of a path: where, the point its piece comes from (itself: the path's first), and how wide its piece is (1: the channel). */
export interface PathPoint {
  x: number;
  y: number;
  z: number;
  from: number;
  width: number;
}

/** The most pieces a channel is drawn in, the most of a fork, and the most points of a whole path. */
const MAX_PIECES = 40;
const FORK_PIECES = 6;
export const MAX_POINTS = 96;
/** How much of its sideways stray a channel takes up and down. */
const VERTICAL = 0.45;
/** A fork's width at its root, as a share of the channel's. */
const FORK_WIDTH = 0.66;

const rng = new Rng(1);
const lat = new Float64Array(MAX_PIECES + 1);
const vert = new Float64Array(MAX_PIECES + 1);

/** Which stroke a bolt that lasts `time` s in `strokes` strokes is on at `age`, and how bright it is then (0..1). */
export function strokeOf(age: number, time: number, strokes: number): { stroke: number; bright: number } {
  if (age < 0 || age >= time || strokes <= 0) return { stroke: 0, bright: 0 };
  const each = time / strokes;
  const stroke = Math.min(strokes - 1, Math.floor(age / each));
  const phase = (age - stroke * each) / each;
  return { stroke, bright: (1 - stroke / (strokes + 0.5)) * Math.exp(-3.5 * phase) };
}

function put(out: PathPoint[], i: number, x: number, y: number, z: number, from: number, width: number): void {
  const p = out[i] ?? (out[i] = { x: 0, y: 0, z: 0, from: 0, width: 1 });
  p.x = x;
  p.y = y;
  p.z = z;
  p.from = from;
  p.width = width;
}

/**
 * The path of a bolt from (x0, y0, z0) to (x1, y1, z1) into `out` (its points are reused): the channel's points
 * first, in order, then its forks'. How many points; each but the first is a piece from its `from`.
 */
export function lightningPath(out: PathPoint[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, look: Pick<LightningLook, "piece" | "jag" | "forkEvery" | "fork">, seed: number): number {
  rng.reseed(seed);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const flat = Math.hypot(dx, dy);
  const len = Math.hypot(flat, dz);
  const n = Math.min(MAX_PIECES, Math.max(2, Math.ceil(len / Math.max(0.05, look.piece))));
  const ux = flat > 1e-6 ? dx / flat : 1;
  const uy = flat > 1e-6 ? dy / flat : 0;
  // A random walk either side of the line and one up and down, each tied down at both ends.
  lat[0] = vert[0] = 0;
  for (let i = 1; i <= n; i++) {
    lat[i] = lat[i - 1]! + rng.range(-1, 1);
    vert[i] = vert[i - 1]! + rng.range(-1, 1);
  }
  const step = len / n;
  const amp = look.jag * step;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const side = (lat[i]! - t * lat[n]!) * amp;
    const up = (vert[i]! - t * vert[n]!) * amp * VERTICAL;
    put(out, i, x0 + dx * t - uy * side, y0 + dy * t + ux * side, Math.max(0.05, z0 + dz * t + up), Math.max(0, i - 1), 1);
  }
  let count = n + 1;
  if (!(look.forkEvery > 0) || !(look.fork > 0)) return count;
  // Forks: every so often along it, off to one side, a share of what is left of it long.
  let until = look.forkEvery * rng.range(0.25, 1);
  for (let i = 1; i < n && count < MAX_POINTS - FORK_PIECES; i++) {
    until -= step;
    if (until > 0) continue;
    until = look.forkEvery * rng.range(0.6, 1.4);
    const length = look.fork * len * (1 - i / n) * rng.range(0.6, 1.1);
    if (length < step * 0.8) continue;
    const pieces = Math.min(FORK_PIECES, Math.max(2, Math.round(length / step)));
    const turn = (rng.chance(0.5) ? 1 : -1) * rng.range(0.35, 0.85);
    const fx = ux * Math.cos(turn) - uy * Math.sin(turn);
    const fy = ux * Math.sin(turn) + uy * Math.cos(turn);
    const root = out[i]!;
    let px = root.x;
    let py = root.y;
    let pz = root.z;
    let from = i;
    for (let j = 1; j <= pieces; j++) {
      const stray = rng.range(-1, 1) * amp * 0.9;
      px += fx * (length / pieces) - fy * stray;
      py += fy * (length / pieces) + fx * stray;
      pz = Math.max(0.05, pz + rng.range(-1, 0.6) * amp * VERTICAL);
      put(out, count, px, py, pz, from, FORK_WIDTH * (1 - (0.5 * (j - 1)) / pieces));
      from = count++;
    }
  }
  return count;
}
