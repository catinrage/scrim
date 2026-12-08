/**
 * A cloud's look at walls (the playtest round: smoke stays out of walls): the
 * tiles a cloud floods (sim/areas/flood.ts) as its looks read them — the
 * veil, the smoke's own density and glow, the light through it, its puffs —
 * with the cut softened just before a wall's face, so the smoke thins over
 * the last few decimetres to nothing at the face: never on a wall's top,
 * never in the corridor behind it. Sight (the sim, the eye's row) takes the
 * tiles as they are.
 *
 * The CPU twin of render/glsl/smoke-flood.ts; keep the two in step.
 */
import type { FloodView } from "../render/frame";
import { floodHas, type Flood } from "../sim/areas/flood";

export type { FloodView } from "../render/frame";

/**
 * The soft cut: the flood's tiles read bilinearly between their centres
 * (0.5 at a flooded tile's face onto one it does not fill), through this
 * smoothstep — none at the face, whole `to − 0.5` m (0.3) before it.
 */
import { FLOOD_EDGE } from "../render/render-constants";
export { FLOOD_EDGE };

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const has = (f: FloodView, tx: number, ty: number): number => (floodHas(f as Flood, tx, ty) ? 1 : 0);

/** How much of a cloud with flood `f` is at (x, y), 0..1 (no flood: 1 everywhere). */
export function floodSoft(f: FloodView | undefined, x: number, y: number): number {
  if (!f || f.w <= 0) return 1;
  const qx = x - 0.5;
  const qy = y - 0.5;
  const tx = Math.floor(qx);
  const ty = Math.floor(qy);
  const fx = qx - tx;
  const fy = qy - ty;
  const top = has(f, tx, ty) * (1 - fx) + has(f, tx + 1, ty) * fx;
  const bottom = has(f, tx, ty + 1) * (1 - fx) + has(f, tx + 1, ty + 1) * fx;
  return smoothstep(FLOOD_EDGE.from, FLOOD_EDGE.to, top * (1 - fy) + bottom * fy);
}
