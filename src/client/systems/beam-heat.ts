/**
 * The colour of hot metal and stone (Phase 4: the laser rifle's molten spots, the burn paths round's hot line):
 * white-hot to orange to a dull red, by heat. Apart from beam-burns.ts so the hot line (beam-trail.ts) reads it
 * without an import cycle.
 */
import type { RGB } from "../../core/math";

/** Hot metal's colours, white-hot to a dull red (linear HDR), by heat 1 → 0. */
const WHITE: RGB = [7, 5.2, 2.8];
const ORANGE: RGB = [4.2, 1.5, 0.25];
const RED: RGB = [1.3, 0.16, 0.02];

/** The colour of hot metal at heat `h` (0..1), into `out`; `white` its white heat (a beam's colour tinges it). */
export function heatColor(h: number, out: [number, number, number], white: RGB = WHITE): [number, number, number] {
  const k = Math.max(0, Math.min(1, h));
  const [a, b, t] = k > 0.55 ? [ORANGE, white, (k - 0.55) / 0.45] : k > 0.2 ? [RED, ORANGE, (k - 0.2) / 0.35] : [RED, RED, 0];
  const dim = k > 0.2 ? 1 : k / 0.2;
  for (let i = 0; i < 3; i++) out[i] = (a[i]! + (b[i]! - a[i]!) * t) * dim;
  return out;
}
