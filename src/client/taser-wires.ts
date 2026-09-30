/**
 * A taser's wires as drawn (client/systems/taser.ts; its look's `wires`): each is a curve from the cartridge's face
 * to a probe — nearly taut behind the probes in flight, sagging a little between the gun and a body — cut into
 * straight pieces the particles' Wire kind draws (a thin lit cylinder from its head back its length); and, dropped, a
 * slack line lying on the floor, meandering, looped where it paid out.
 *
 * Pure: shapes from their ends and a seed (the same wire keeps its bow frame to frame).
 */
import { Rng } from "../core/rng";
import type { WireLook } from "./looks";
import { LIT_KIND, type FrameParticle, type Particles } from "./particles";

export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** Pieces a hanging wire is drawn in, and a lying one's points. */
export const HANGING_PIECES = 8;
export const LYING_POINTS = 14;
/** A wire's sideways bow over its length (share of it: a seeded -1..1 × this), taut and hanging. */
const BOW = 0.035;
/** How high off the floor a lying wire is drawn (m): over the ground it lies on. */
const ON_FLOOR = 0.012;

const piece: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: LIT_KIND.Wire, dirX: 1, dirY: 0, stretch: 0, seed: 0 };
const a: P3 = { x: 0, y: 0, z: 0 };
const b: P3 = { x: 0, y: 0, z: 0 };

/** Draw the straight piece from p0 to p1 (a Wire particle at their mean height). Returns 1 if drawn. */
export function drawPiece(lit: Particles, look: WireLook, p0: Readonly<P3>, p1: Readonly<P3>, alpha: number): number {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-4 || alpha <= 0.003) return 0;
  piece.x = p1.x;
  piece.y = p1.y;
  piece.z = (p0.z + p1.z) / 2;
  piece.dirX = dx / d;
  piece.dirY = dy / d;
  piece.stretch = d;
  piece.size = look.width;
  piece.color = look.color;
  piece.alpha = alpha;
  lit.emit(piece);
  return 1;
}

/**
 * Where a hanging wire from `from` to `to` is `t` (0..1) along it, into `out`: the straight line, bowed sideways by
 * `bow` (-1..1) and sagging by `sag` m at its middle.
 */
export function hangingAt(from: Readonly<P3>, to: Readonly<P3>, t: number, bow: number, sag: number, out: P3): P3 {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const arch = 4 * t * (1 - t);
  // Across the line (−dy, dx) is as long as the line: the bow is its share of the length.
  const side = bow * BOW * arch;
  out.x = from.x + dx * t - dy * side;
  out.y = from.y + dy * t + dx * side;
  out.z = from.z + (to.z - from.z) * t - sag * arch;
  return out;
}

/**
 * A hanging wire from `from` to `to` (bow -1..1, sag m at its middle), where `seen` says a point shows (the fog of
 * war). Returns the pieces drawn.
 */
export function drawHanging(lit: Particles, look: WireLook, from: Readonly<P3>, to: Readonly<P3>, bow: number, sag: number, alpha: number, seen: (p: Readonly<P3>) => boolean): number {
  let drawn = 0;
  hangingAt(from, to, 0, bow, sag, a);
  for (let i = 1; i <= HANGING_PIECES; i++) {
    hangingAt(from, to, i / HANGING_PIECES, bow, sag, b);
    if (seen(b)) drawn += drawPiece(lit, look, a, b, alpha);
    a.x = b.x;
    a.y = b.y;
    a.z = b.z;
  }
  return drawn;
}

const lay = new Rng(1);

/**
 * A wire dropped from `from` to `to`, lying slack on the floor (`ground(x, y)`: its height there): LYING_POINTS
 * points (x, y, z each) into `out` from `at`, meandering either side of the line (two seeded waves) with a loose loop
 * near the gun, where it paid out. Returns `out`.
 */
export function lyingWire(from: Readonly<P3>, to: Readonly<P3>, seed: number, ground: (x: number, y: number) => number, out: Float32Array, at = 0): Float32Array {
  lay.reseed(seed);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.max(0.05, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  const w1 = lay.range(-0.12, 0.12) * Math.min(1, len / 3);
  const w2 = lay.range(-0.06, 0.06) * Math.min(1, len / 3);
  const f2 = lay.range(2.2, 3.6);
  const loop = lay.range(0.18, 0.32);
  const loopSide = lay.chance(0.5) ? 1 : -1;
  for (let i = 0; i < LYING_POINTS; i++) {
    const t = i / (LYING_POINTS - 1);
    // Two waves across it; near the gun end a loose loop (the wire payed out in a heap there).
    let off = w1 * Math.sin(Math.PI * t) + w2 * Math.sin(Math.PI * f2 * t);
    const inLoop = t < loop ? Math.sin((t / loop) * Math.PI) : 0;
    off += inLoop * 0.14 * loopSide * Math.min(1, len / 2);
    const x = from.x + dx * t + nx * off;
    const y = from.y + dy * t + ny * off;
    out[at + i * 3] = x;
    out[at + i * 3 + 1] = y;
    out[at + i * 3 + 2] = ground(x, y) + ON_FLOOR;
  }
  return out;
}

/** Draw a lying wire's points (`pts` from `at`: LYING_POINTS of them) where `seen` says they show. Returns the pieces. */
export function drawLying(lit: Particles, look: WireLook, pts: Float32Array, at: number, alpha: number, seen: (p: Readonly<P3>) => boolean): number {
  let drawn = 0;
  for (let i = 1; i < LYING_POINTS; i++) {
    const o = at + i * 3;
    a.x = pts[o - 3]!;
    a.y = pts[o - 2]!;
    a.z = pts[o - 1]!;
    b.x = pts[o]!;
    b.y = pts[o + 1]!;
    b.z = pts[o + 2]!;
    if (seen(b)) drawn += drawPiece(lit, look, a, b, alpha);
  }
  return drawn;
}
