/**
 * What a beam shines through (Phase 4: the laser rifle): the smoke along it, sampled every STEP metres — each cloud's
 * density as the veil has it (client/smoke-light.ts `rowDensity`: its soft profile, its flood — never past a wall —,
 * less the holes carved through it), with the cloud's height profile at the beam's height — and the weather's mist
 * and blowing dust, which fill the air everywhere. The beams system thickens and brightens the beam's glow by them
 * (client/systems/beams.ts): a laser shows its path through a cloud, a mist or a dust storm.
 *
 * Pure: no GL.
 */
import type { SmokeView } from "../render/frame";
import { VEIL } from "./smoke-veil";
import { smoothstep } from "../core/math";
import { rowDensity } from "./smoke-light";

/** Metres between samples along a beam. */
export const MEDIUM_STEP = 0.4;
/** Most samples taken along one beam (40 m at MEDIUM_STEP: its range). */
export const MAX_SAMPLES = 101;
/** Every cloud (bits of `smokes`). */
const ALL = 0x7fffffff;

/** How much of a cloud's density there is `z` m over its ground: whole to VEIL.full, fading to nothing at VEIL.top. */
export const smokeAtHeight = (z: number): number => 1 - smoothstep(VEIL.full, VEIL.top, z);

/**
 * The smoke's density every MEDIUM_STEP m along a beam from (x0, y0) to (x1, y1), `z` m up, into `out` (0 where there
 * is none); returns how many samples (at least 2: its ends).
 */
export function smokeAlong(smokes: readonly SmokeView[], x0: number, y0: number, x1: number, y1: number, z: number, out: Float32Array): number {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.min(MAX_SAMPLES, Math.max(2, Math.ceil(len / MEDIUM_STEP) + 1), out.length);
  if (smokes.length === 0) {
    out.fill(0, 0, n);
    return n;
  }
  const up = smokeAtHeight(z);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    out[i] = up > 0 ? rowDensity(smokes, ALL, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t) * up : 0;
  }
  return n;
}

/** How thick the air itself is for a beam's glow (0..~1): the weather's mist, and blowing dust a little less. */
export const airGlow = (mist: number, dust: number): number => Math.min(1, mist + dust * 0.7);
