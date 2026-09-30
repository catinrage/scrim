/**
 * A current through a body (a status look's `shock` body — a taser's stun; client/systems/status-fx.ts drives it):
 *
 * - ARCS crackling over it: jagged blue-white filaments from one point of the torso to another, a glow round a hot
 *   core (the particles' Beam kinds), jumping to new paths `flicker` times a second, each flickering;
 * - SPARKS spitting off it, falling;
 * - a flickering LIGHT round it: a blue flash by day, and by night the floor and the walls lit round the body.
 *
 * Its shapes come from a seeded generator keyed by the body and the moment (the sim never sees them): the same frame
 * draws the same arcs.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import type { LightInput } from "../frame-builder";
import type { ShockBody } from "../looks/status-looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle, type Particles } from "../particles";

/** The torso the arcs play over: its radius (m), and from how high above the floor up to how far under the body's top. */
const TORSO = { r: 0.23, low: 0.42, under: 0.12 } as const;
/** An arc's kinks, how far each strays off its line (share of its length), its glow and core half widths (m). */
const ARC = { kinks: 4, stray: 0.28, glow: 0.04, core: 0.007 } as const;
/** The light's priority (a muzzle flash's, under a blast's), and its height over the chest. */
const PRIORITY = 3;

const arcRng = new Rng(1);
const piece: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: 0, dirX: 1, dirY: 0, stretch: 0, seed: 0 };
const pts: { x: number; y: number; z: number }[] = Array.from({ length: ARC.kinks + 2 }, () => ({ x: 0, y: 0, z: 0 }));
/** An arc's two ends (scratch). */
const ends = [
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 0 },
];

/** A point on the torso's surface round (x, y), at a height between `z0` and `z1`, from the arc generator. */
function onTorso(x: number, y: number, z0: number, z1: number, out: { x: number; y: number; z: number }): void {
  const a = arcRng.range(0, Math.PI * 2);
  const r = TORSO.r * arcRng.range(0.75, 1.05);
  out.x = x + Math.cos(a) * r;
  out.y = y + Math.sin(a) * r;
  out.z = arcRng.range(z0, z1);
}

/**
 * One jagged filament from `a` to `b` (its kinks from the arc generator) into the glow and lit batches: a glow
 * `k` bright round a core. Returns the pieces drawn.
 */
export function drawArc(glow: Particles, lit: Particles, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, color: RGB, k: number, scale = 1): number {
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  if (len < 1e-3) return 0;
  // Across the line in plan (the view is from above: sideways strays show).
  const px = -(b.y - a.y) / Math.max(1e-6, Math.hypot(b.x - a.x, b.y - a.y));
  const py = (b.x - a.x) / Math.max(1e-6, Math.hypot(b.x - a.x, b.y - a.y));
  const n = ARC.kinks + 1;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const off = i === 0 || i === n ? 0 : arcRng.range(-ARC.stray, ARC.stray) * len;
    const p = pts[i]!;
    p.x = a.x + (b.x - a.x) * t + px * off;
    p.y = a.y + (b.y - a.y) * t + py * off;
    p.z = a.z + (b.z - a.z) * t + arcRng.range(-0.3, 0.3) * ARC.stray * len;
  }
  let drawn = 0;
  for (let i = 1; i <= n; i++) {
    const p0 = pts[i - 1]!;
    const p1 = pts[i]!;
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-4) continue;
    piece.x = p1.x;
    piece.y = p1.y;
    piece.z = (p0.z + p1.z) / 2;
    piece.dirX = dx / d;
    piece.dirY = dy / d;
    piece.stretch = d;
    piece.seed = arcRng.next();
    piece.kind = GLOW_KIND.Beam;
    piece.size = ARC.glow * scale;
    piece.color = color;
    piece.alpha = k * 0.8;
    glow.emit(piece);
    piece.kind = LIT_KIND.Beam;
    piece.size = ARC.core * scale;
    piece.alpha = Math.min(1, k * 1.2);
    lit.emit(piece);
    drawn++;
  }
  return drawn;
}

/**
 * The arcs over a shocked body standing at (x, y), its top `top` m up, `amount` of the status (0..1) at sim time
 * `time`; `seed` keeps each body's own. Returns the pieces drawn.
 */
export function shockArcs(glow: Particles, lit: Particles, look: ShockBody, amount: number, x: number, y: number, top: number, time: number, seed: number): number {
  const frame = Math.floor(time * look.flicker);
  let drawn = 0;
  const z0 = TORSO.low;
  const z1 = Math.max(z0 + 0.1, top - TORSO.under);
  const a = ends[0]!;
  const b = ends[1]!;
  for (let i = 0; i < look.arcs; i++) {
    // Each arc keeps its path for a frame of the flicker, the next one jumps (arcs out of step with each other).
    arcRng.reseed(((seed * 7919) ^ ((frame + i * 3) * 104729) ^ (i * 15485863)) >>> 0);
    // Some moments an arc is out (the current's pulses): it flickers.
    if (arcRng.next() > 0.8) continue;
    onTorso(x, y, z0, z1, a);
    onTorso(x, y, z0, z1, b);
    drawn += drawArc(glow, lit, a, b, look.color, amount * arcRng.range(0.55, 1));
  }
  return drawn;
}

/** Sparks owed to a body (fractions carry), spat off it while it is shocked: `amount` of the status, over `dt` s. */
export function shockSparks(glow: Particles, rng: Rng, look: ShockBody, owed: number, amount: number, x: number, y: number, top: number, dt: number): number {
  let left = owed + look.sparks * amount * dt;
  while (left >= 1) {
    left--;
    const ang = rng.range(0, Math.PI * 2);
    const z = rng.range(TORSO.low, Math.max(TORSO.low + 0.1, top - TORSO.under));
    const v = rng.range(1.2, 3.2);
    glow.spawn({
      x: x + Math.cos(ang) * TORSO.r,
      y: y + Math.sin(ang) * TORSO.r,
      z,
      vx: Math.cos(ang) * v,
      vy: Math.sin(ang) * v,
      vz: rng.range(-0.5, 1.8),
      life: rng.range(0.12, 0.3),
      size: 0.012,
      color: [look.color[0] * 1.3, look.color[1] * 1.2, look.color[2]],
      gravity: 9.8,
      drag: 2.5,
      kind: GLOW_KIND.Spark,
      stretch: 0.018,
      walls: true,
    });
  }
  return left;
}

/** The light a shocked body throws this frame (a flicker over its pulses), into `out`: over its chest. */
export function shockLight(look: ShockBody, amount: number, x: number, y: number, top: number, time: number, seed: number, out: LightInput & { color: [number, number, number] }): number {
  // The pulses, 19 a second, and a slower shimmer: bright, dim, bright.
  const pulse = 0.55 + 0.45 * Math.abs(Math.sin(time * Math.PI * 19 + seed));
  const k = amount * pulse * (0.75 + 0.25 * Math.sin(time * 7.3 + seed * 3));
  out.x = x;
  out.y = y;
  out.z = top - 0.25;
  out.radius = look.reach;
  out.shadows = true;
  out.priority = PRIORITY;
  for (let i = 0; i < 3; i++) out.color[i] = look.light[i]! * k;
  return k;
}
